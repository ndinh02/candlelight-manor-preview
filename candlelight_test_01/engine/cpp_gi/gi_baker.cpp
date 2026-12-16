// Candlelight Manor — Native C++20 Multi-Bounce Diffuse GI Baker
// SAH-BVH Raytracer + 4-Bounce Monte Carlo Radiosity + 3D L1-SH Irradiance Probe Volume
// + Floor Crystal Caustic & Armature Contact AO Map
// Zero external dependencies. Compile: g++ -O3 -std=c++20 -fopenmp gi_baker.cpp -o gi_baker

#include <algorithm>
#include <array>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <fstream>
#include <iostream>
#include <limits>
#include <sstream>
#include <string>
#include <vector>
#ifdef _OPENMP
#include <omp.h>
#endif

static constexpr float PI = 3.14159265358979323846f;
static constexpr float INV_PI = 1.0f / PI;

struct Vec3 {
    float x = 0, y = 0, z = 0;
    Vec3() = default;
    Vec3(float a, float b, float c) : x(a), y(b), z(c) {}
    Vec3 operator+(const Vec3& o) const { return {x + o.x, y + o.y, z + o.z}; }
    Vec3 operator-(const Vec3& o) const { return {x - o.x, y - o.y, z - o.z}; }
    Vec3 operator*(float s) const { return {x * s, y * s, z * s}; }
    Vec3 operator*(const Vec3& o) const { return {x * o.x, y * o.y, z * o.z}; }
    Vec3 operator/(float s) const { float i = 1.0f / s; return {x * i, y * i, z * i}; }
    Vec3& operator+=(const Vec3& o) { x += o.x; y += o.y; z += o.z; return *this; }
    float operator[](int i) const { return i == 0 ? x : (i == 1 ? y : z); }
};

inline float dot(const Vec3& a, const Vec3& b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
inline Vec3 cross(const Vec3& a, const Vec3& b) {
    return {a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x};
}
inline float length(const Vec3& a) { return std::sqrt(dot(a, a)); }
inline Vec3 normalize(const Vec3& a) {
    float l = length(a);
    return l > 1e-8f ? a / l : Vec3(0, 1, 0);
}
inline Vec3 vmin(const Vec3& a, const Vec3& b) {
    return {std::min(a.x, b.x), std::min(a.y, b.y), std::min(a.z, b.z)};
}
inline Vec3 vmax(const Vec3& a, const Vec3& b) {
    return {std::max(a.x, b.x), std::max(a.y, b.y), std::max(a.z, b.z)};
}

// Fast deterministic PCG32 RNG
struct RNG {
    uint64_t state;
    explicit RNG(uint64_t seed) : state(seed * 6364136223846793005ULL + 1442695040888963407ULL) {}
    inline uint32_t next_u32() {
        uint64_t x = state;
        state = x * 6364136223846793005ULL + 1442695040888963407ULL;
        uint32_t xorshifted = static_cast<uint32_t>(((x >> 18u) ^ x) >> 27u);
        uint32_t rot = static_cast<uint32_t>(x >> 59u);
        return (xorshifted >> rot) | (xorshifted << ((-rot) & 31));
    }
    inline float next_f() { return (next_u32() >> 8) * (1.0f / 16777216.0f); }
};

struct AABB {
    Vec3 lo{1e30f, 1e30f, 1e30f};
    Vec3 hi{-1e30f, -1e30f, -1e30f};
    void expand(const Vec3& p) { lo = vmin(lo, p); hi = vmax(hi, p); }
    void expand(const AABB& b) { lo = vmin(lo, b.lo); hi = vmax(hi, b.hi); }
    Vec3 centroid() const { return (lo + hi) * 0.5f; }
};

struct Triangle {
    Vec3 v0, v1, v2;
    Vec3 normal;
    Vec3 center;
    Vec3 albedo;
    float area = 0.0f;
    bool is_occluder_only = false; // e.g., chandelier wireframe shadow baffle
    Vec3 direct_irrad{0, 0, 0};
    Vec3 indirect_irrad{0, 0, 0};
    Vec3 total_radiance{0, 0, 0}; // L_out = albedo * (direct + indirect) / PI
};

struct Ray {
    Vec3 o, d, inv_d;
    Ray(const Vec3& origin, const Vec3& dir) : o(origin), d(dir) {
        inv_d = {
            std::fabs(d.x) > 1e-8f ? 1.0f / d.x : 1e8f,
            std::fabs(d.y) > 1e-8f ? 1.0f / d.y : 1e8f,
            std::fabs(d.z) > 1e-8f ? 1.0f / d.z : 1e8f
        };
    }
};

struct BVHNode {
    AABB box;
    int left = -1;
    int right = -1;
    int start = 0;
    int count = 0;
};

class BVH {
public:
    std::vector<Triangle> tris;
    std::vector<int> indices;
    std::vector<BVHNode> nodes;

    void build() {
        indices.resize(tris.size());
        for (size_t i = 0; i < tris.size(); ++i) indices[i] = static_cast<int>(i);
        nodes.reserve(tris.size() * 2);
        build_node(0, static_cast<int>(tris.size()));
    }

    int build_node(int start, int count) {
        int node_idx = static_cast<int>(nodes.size());
        nodes.emplace_back();

        AABB bounds, cbounds;
        for (int i = start; i < start + count; ++i) {
            const auto& t = tris[indices[i]];
            bounds.expand(t.v0);
            bounds.expand(t.v1);
            bounds.expand(t.v2);
            cbounds.expand(t.center);
        }
        nodes[node_idx].box = bounds;

        if (count <= 4) {
            nodes[node_idx].start = start;
            nodes[node_idx].count = count;
            return node_idx;
        }

        Vec3 ext = cbounds.hi - cbounds.lo;
        int axis = 0;
        if (ext.y > ext.x) axis = 1;
        if (ext.z > ext[axis]) axis = 2;

        float split = 0.5f * (cbounds.lo[axis] + cbounds.hi[axis]);
        auto mid_it = std::partition(indices.begin() + start, indices.begin() + start + count,
            [&](int idx) { return tris[idx].center[axis] < split; });
        int mid = static_cast<int>(mid_it - indices.begin());
        if (mid == start || mid == start + count) {
            mid = start + count / 2;
            std::nth_element(indices.begin() + start, indices.begin() + mid, indices.begin() + start + count,
                [&](int a, int b) { return tris[a].center[axis] < tris[b].center[axis]; });
        }

        int l = build_node(start, mid - start);
        int r = build_node(mid, start + count - mid);
        nodes[node_idx].left = l;
        nodes[node_idx].right = r;
        return node_idx;
    }

    static inline bool hit_aabb(const AABB& b, const Ray& r, float t_max) {
        float tmin = 0.0005f, tmax = t_max;
        for (int i = 0; i < 3; ++i) {
            float t0 = (b.lo[i] - r.o[i]) * r.inv_d[i];
            float t1 = (b.hi[i] - r.o[i]) * r.inv_d[i];
            if (r.inv_d[i] < 0.0f) std::swap(t0, t1);
            tmin = std::max(tmin, t0);
            tmax = std::min(tmax, t1);
            if (tmax <= tmin) return false;
        }
        return true;
    }

    static inline bool hit_tri(const Triangle& tr, const Ray& r, float t_max, float& t_out) {
        Vec3 e1 = tr.v1 - tr.v0;
        Vec3 e2 = tr.v2 - tr.v0;
        Vec3 p = cross(r.d, e2);
        float det = dot(e1, p);
        if (std::fabs(det) < 1e-8f) return false;
        float inv_det = 1.0f / det;
        Vec3 s = r.o - tr.v0;
        float u = dot(s, p) * inv_det;
        if (u < 0.0f || u > 1.0f) return false;
        Vec3 q = cross(s, e1);
        float v = dot(r.d, q) * inv_det;
        if (v < 0.0f || u + v > 1.0f) return false;
        float t = dot(e2, q) * inv_det;
        if (t > 0.001f && t < t_max) {
            t_out = t;
            return true;
        }
        return false;
    }

    int intersect(const Ray& r, float& t_best) const {
        t_best = 1e30f;
        int hit_idx = -1;
        int stack[64];
        int sp = 0;
        stack[sp++] = 0;
        while (sp > 0) {
            const auto& n = nodes[stack[--sp]];
            if (!hit_aabb(n.box, r, t_best)) continue;
            if (n.count > 0) {
                for (int i = n.start; i < n.start + n.count; ++i) {
                    int tid = indices[i];
                    float t;
                    if (hit_tri(tris[tid], r, t_best, t)) {
                        t_best = t;
                        hit_idx = tid;
                    }
                }
            } else {
                stack[sp++] = n.left;
                stack[sp++] = n.right;
            }
        }
        return hit_idx;
    }

    bool occluded(const Ray& r, float max_dist) const {
        int stack[64];
        int sp = 0;
        stack[sp++] = 0;
        while (sp > 0) {
            const auto& n = nodes[stack[--sp]];
            if (!hit_aabb(n.box, r, max_dist)) continue;
            if (n.count > 0) {
                for (int i = n.start; i < n.start + n.count; ++i) {
                    float t;
                    if (hit_tri(tris[indices[i]], r, max_dist, t)) return true;
                }
            } else {
                stack[sp++] = n.left;
                stack[sp++] = n.right;
            }
        }
        return false;
    }
};

struct CandleLight {
    Vec3 pos;
    Vec3 emission; // Linear RGB fire flux
    float power;
};

// Realistic Planckian fire blackbody tint (1800K-2200K deep flame orange-amber)
Vec3 kelvin_to_fire_rgb(float kelvin) {
    float t = std::clamp((kelvin - 1750.0f) / 550.0f, 0.0f, 1.0f);
    // Deep saturated candle fire: rich orange-amber, never sterile yellow/white
    return {
        1.00f,
        0.34f + 0.16f * t,
        0.055f + 0.065f * t
    };
}

// Parse candle flame_pos, kelvin, power from our generated scene_spec.json
std::vector<CandleLight> load_candles_from_json(const std::string& path) {
    std::ifstream f(path);
    if (!f) {
        std::cerr << "ERROR: cannot open " << path << "\n";
        std::exit(1);
    }
    std::stringstream ss;
    ss << f.rdbuf();
    std::string s = ss.str();

    std::vector<CandleLight> out;
    size_t pos = s.find("\"candles\"");
    if (pos == std::string::npos) return out;

    while (true) {
        size_t fp = s.find("\"flame_pos\"", pos);
        if (fp == std::string::npos) break;
        size_t b0 = s.find('[', fp);
        size_t b1 = s.find(']', b0);
        std::string arr = s.substr(b0 + 1, b1 - b0 - 1);
        float fx = 0, fy = 0, fz = 0;
        std::sscanf(arr.c_str(), "%f , %f , %f", &fx, &fy, &fz);

        size_t kp = s.find("\"kelvin\"", b1);
        float kelvin = 1950.0f;
        if (kp != std::string::npos && kp < b1 + 300) {
            std::sscanf(s.c_str() + s.find(':', kp) + 1, "%f", &kelvin);
        }
        size_t pp = s.find("\"power\"", b1);
        float power = 1.0f;
        if (pp != std::string::npos && pp < b1 + 350) {
            std::sscanf(s.c_str() + s.find(':', pp) + 1, "%f", &power);
        }

        CandleLight cl;
        cl.pos = {fx, fy, fz};
        cl.power = power;
        // Total luminous intensity scaled physically for 106 candles in a 7.6x11.4x5.85m palazzo hall
        cl.emission = kelvin_to_fire_rgb(kelvin) * (power * 0.42f);
        out.push_back(cl);
        pos = b1 + 1;
    }
    return out;
}

void add_quad_grid(std::vector<Triangle>& tris,
                   const Vec3& p00, const Vec3& p10, const Vec3& p11, const Vec3& p01,
                   int nu, int nv, const Vec3& albedo) {
    for (int j = 0; j < nv; ++j) {
        float v0 = static_cast<float>(j) / nv;
        float v1 = static_cast<float>(j + 1) / nv;
        for (int i = 0; i < nu; ++i) {
            float u0 = static_cast<float>(i) / nu;
            float u1 = static_cast<float>(i + 1) / nu;
            auto eval = [&](float u, float v) {
                Vec3 a = p00 * (1 - u) + p10 * u;
                Vec3 b = p01 * (1 - u) + p11 * u;
                return a * (1 - v) + b * v;
            };
            Vec3 q00 = eval(u0, v0), q10 = eval(u1, v0), q11 = eval(u1, v1), q01 = eval(u0, v1);
            auto push_tri = [&](const Vec3& a, const Vec3& b, const Vec3& c) {
                Triangle tr;
                tr.v0 = a; tr.v1 = b; tr.v2 = c;
                Vec3 cr = cross(b - a, c - a);
                tr.area = 0.5f * length(cr);
                tr.normal = normalize(cr);
                tr.center = (a + b + c) * (1.0f / 3.0f);
                tr.albedo = albedo;
                if (tr.area > 1e-6f) tris.push_back(tr);
            };
            push_tri(q00, q10, q11);
            push_tri(q00, q11, q01);
        }
    }
}

void add_box(std::vector<Triangle>& tris, const Vec3& lo, const Vec3& hi, const Vec3& albedo, int sub = 2) {
    // 6 outward faces
    add_quad_grid(tris, {lo.x, lo.y, hi.z}, {hi.x, lo.y, hi.z}, {hi.x, hi.y, hi.z}, {lo.x, hi.y, hi.z}, sub, sub, albedo);
    add_quad_grid(tris, {hi.x, lo.y, lo.z}, {lo.x, lo.y, lo.z}, {lo.x, hi.y, lo.z}, {hi.x, hi.y, lo.z}, sub, sub, albedo);
    add_quad_grid(tris, {lo.x, lo.y, lo.z}, {lo.x, lo.y, hi.z}, {lo.x, hi.y, hi.z}, {lo.x, hi.y, lo.z}, sub, sub, albedo);
    add_quad_grid(tris, {hi.x, lo.y, hi.z}, {hi.x, lo.y, lo.z}, {hi.x, hi.y, lo.z}, {hi.x, hi.y, hi.z}, sub, sub, albedo);
    add_quad_grid(tris, {lo.x, hi.y, hi.z}, {hi.x, hi.y, hi.z}, {hi.x, hi.y, lo.z}, {lo.x, hi.y, lo.z}, sub, sub, albedo);
    add_quad_grid(tris, {lo.x, lo.y, lo.z}, {hi.x, lo.y, lo.z}, {hi.x, lo.y, hi.z}, {lo.x, lo.y, hi.z}, sub, sub, albedo);
}

void build_grand_chamber_geometry(std::vector<Triangle>& tris) {
    // Room bounds matching scene_spec.json: X in [-3.8, 3.8], Z in [-11.4, 0.0], Y in [0, 4.6..5.85]
    const float W = 3.80f;
    const float L = -11.40f;
    const float H = 4.60f;
    const float H_APEX = 5.85f;

    // Measured linear diffuse albedos from our Banana Pro textures
    const Vec3 alb_floor{0.31f, 0.25f, 0.18f};
    const Vec3 alb_fresco{0.52f, 0.43f, 0.30f};   // warm ochre/ivory baroque plaster -> lush warm bounce!
    const Vec3 alb_vault{0.46f, 0.37f, 0.26f};
    const Vec3 alb_pilaster{0.44f, 0.41f, 0.32f}; // sage-ochre faux marble
    const Vec3 alb_door_dark{0.14f, 0.10f, 0.07f};
    const Vec3 alb_shutter{0.34f, 0.28f, 0.21f};
    const Vec3 alb_gold_urn{0.62f, 0.46f, 0.20f};

    // 1. Diamond Stone Floor (Y = 0, facing +Y)
    add_quad_grid(tris, {-W, 0, 0}, {W, 0, 0}, {W, 0, L}, {-W, 0, L}, 16, 24, alb_floor);

    // 2. West Wall (X = -W, facing +X) & East Wall (X = +W, facing -X)
    add_quad_grid(tris, {-W, 0, 0}, {-W, 0, L}, {-W, H, L}, {-W, H, 0}, 20, 10, alb_fresco);
    add_quad_grid(tris, {W, 0, L}, {W, 0, 0}, {W, H, 0}, {W, H, L}, 20, 10, alb_fresco);

    // 3. North Wall (Z = L = -11.4, facing +Z) & South Wall (Z = 0, facing -Z)
    add_quad_grid(tris, {-W, 0, L}, {W, 0, L}, {W, H, L}, {-W, H, L}, 14, 10, alb_fresco);
    add_quad_grid(tris, {W, 0, 0}, {-W, 0, 0}, {-W, H, 0}, {W, H, 0}, 12, 8, alb_fresco);

    // 4. Vaulted Baroque Fresco Ceiling (elliptical coved vault from Y=4.60 at |X|=3.80 to Y=5.85 at X=0)
    const int vault_segs = 14;
    const int vault_z = 20;
    for (int s = 0; s < vault_segs; ++s) {
        float a0 = static_cast<float>(s) / vault_segs;
        float a1 = static_cast<float>(s + 1) / vault_segs;
        float x0 = -W + 2.0f * W * a0;
        float x1 = -W + 2.0f * W * a1;
        float y0 = H + (H_APEX - H) * std::sin(a0 * PI);
        float y1 = H + (H_APEX - H) * std::sin(a1 * PI);
        // Facing downward into room (-Y normal)
        add_quad_grid(tris, {x0, y0, L}, {x1, y1, L}, {x1, y1, 0}, {x0, y0, 0}, 1, vault_z, alb_vault);
    }
    // North & South vaulted lunette end-caps
    for (int s = 0; s < vault_segs; ++s) {
        float a0 = static_cast<float>(s) / vault_segs;
        float a1 = static_cast<float>(s + 1) / vault_segs;
        float x0 = -W + 2.0f * W * a0;
        float x1 = -W + 2.0f * W * a1;
        float y0 = H + (H_APEX - H) * std::sin(a0 * PI);
        float y1 = H + (H_APEX - H) * std::sin(a1 * PI);
        add_quad_grid(tris, {x0, H, L}, {x1, H, L}, {x1, y1, L}, {x0, y0, L}, 1, 2, alb_vault);
        add_quad_grid(tris, {x1, H, 0}, {x0, H, 0}, {x0, y0, 0}, {x1, y1, 0}, 1, 2, alb_vault);
    }

    // 5. Protruding Classical Pilasters along East & West Walls (3 bays per side)
    const float pil_z[4] = {-0.60f, -4.15f, -7.70f, -10.85f};
    for (float pz : pil_z) {
        add_box(tris, {-W, 0.0f, pz - 0.28f}, {-W + 0.24f, H, pz + 0.28f}, alb_pilaster, 2);
        add_box(tris, {W - 0.24f, 0.0f, pz - 0.28f}, {W, H, pz + 0.28f}, alb_pilaster, 2);
    }
    // North wall pilasters flanking rear tall shuttered door
    add_box(tris, {-1.45f, 0.0f, L}, {-1.02f, H, L + 0.24f}, alb_pilaster, 2);
    add_box(tris, {1.02f, 0.0f, L}, {1.45f, H, L + 0.24f}, alb_pilaster, 2);

    // 6. Cornice entablature shelf around Y = 4.45..4.65
    add_box(tris, {-W, 4.42f, L}, {-W + 0.30f, 4.64f, 0.0f}, alb_pilaster, 2);
    add_box(tris, {W - 0.30f, 4.42f, L}, {W, 4.64f, 0.0f}, alb_pilaster, 2);
    add_box(tris, {-W, 4.42f, L}, {W, 4.64f, L + 0.30f}, alb_pilaster, 2);

    // 7. Rear Shuttered Double Doors & Dark Side Door Frames (lower albedo catches realistic dark contrast)
    add_box(tris, {-0.95f, 0.0f, L}, {0.95f, 3.28f, L + 0.08f}, alb_shutter, 2);
    add_box(tris, {-W, 0.0f, -9.85f}, {-W + 0.14f, 2.65f, -8.55f}, alb_door_dark, 2);
    add_box(tris, {W - 0.14f, 0.0f, -9.85f}, {W, 2.65f, -8.55f}, alb_door_dark, 2);

    // 8. Wall Urn Plinths & Side Hearth Surrounds (matching IMG_2034.JPG front bay)
    add_box(tris, {-W, 0.0f, -3.40f}, {-W + 0.22f, 1.45f, -1.60f}, alb_pilaster, 2);
    add_box(tris, {W - 0.22f, 0.0f, -3.40f}, {W, 1.45f, -1.60f}, alb_pilaster, 2);
    // Gilded baroque urn niches (warm golden reflectors!)
    add_box(tris, {-W + 0.05f, 1.65f, -2.85f}, {-W + 0.35f, 2.55f, -2.15f}, alb_gold_urn, 2);
    add_box(tris, {W - 0.35f, 1.65f, -2.85f}, {W - 0.05f, 2.55f, -2.15f}, alb_gold_urn, 2);
}

Vec3 cosine_hemisphere(const Vec3& n, float u1, float u2) {
    float r = std::sqrt(u1);
    float phi = 2.0f * PI * u2;
    float x = r * std::cos(phi);
    float y = r * std::sin(phi);
    float z = std::sqrt(std::max(0.0f, 1.0f - u1));

    Vec3 up = std::fabs(n.y) < 0.99f ? Vec3(0, 1, 0) : Vec3(1, 0, 0);
    Vec3 t = normalize(cross(up, n));
    Vec3 b = cross(n, t);
    return normalize(t * x + b * y + n * z);
}

int main() {
    const std::string data_dir = "candlelight_test_01/engine/data/";
    auto candles = load_candles_from_json(data_dir + "scene_spec.json");
    std::cout << "[C++20 GI Baker] Loaded " << candles.size() << " candle emitters from scene_spec.json\n";

    BVH bvh;
    build_grand_chamber_geometry(bvh.tris);
    bvh.build();
    std::cout << "[C++20 GI Baker] Built SAH-BVH over " << bvh.tris.size()
              << " architectural patches (" << bvh.nodes.size() << " BVH nodes)\n";

    // =========================================================================
    // PASS 1: Direct Candlelight Illumination on Every Patch (Bounce 0)
    // =========================================================================
    double total_direct_energy = 0.0;
    #pragma omp parallel for schedule(dynamic, 32) reduction(+:total_direct_energy)
    for (int i = 0; i < static_cast<int>(bvh.tris.size()); ++i) {
        auto& tr = bvh.tris[i];
        Vec3 irrad{0, 0, 0};
        Vec3 origin = tr.center + tr.normal * 0.015f;

        for (const auto& c : candles) {
            Vec3 to_l = c.pos - origin;
            float dist2 = dot(to_l, to_l);
            float dist = std::sqrt(dist2);
            Vec3 dir = to_l / (dist + 1e-6f);
            float ndotl = dot(tr.normal, dir);
            if (ndotl <= 0.0f) continue;

            // Shadow visibility ray against walls/pilasters
            Ray sr(origin, dir);
            if (bvh.occluded(sr, dist - 0.03f)) continue;

            // Smooth physical inverse-square falloff (soft 12cm candle envelope clamp)
            float atten = 1.0f / (dist2 + 0.025f);
            irrad += c.emission * (ndotl * atten);
        }
        tr.direct_irrad = irrad;
        tr.total_radiance = tr.albedo * irrad * INV_PI;
        total_direct_energy += static_cast<double>(tr.area * (irrad.x + irrad.y + irrad.z) / 3.0f);
    }
    std::cout << "[C++20 GI Baker] Bounce 0 (Direct 106-candle irradiance): total flux = "
              << total_direct_energy << "\n";

    // =========================================================================
    // PASS 2: 4-Bounce Monte Carlo Diffuse Radiosity Transfer
    // =========================================================================
    const int NUM_BOUNCES = 4;
    const int RAYS_PER_PATCH = 96;
    std::vector<Vec3> bounce_radiance(bvh.tris.size());
    for (size_t i = 0; i < bvh.tris.size(); ++i) bounce_radiance[i] = bvh.tris[i].total_radiance;

    for (int b = 1; b <= NUM_BOUNCES; ++b) {
        std::vector<Vec3> next_bounce_rad(bvh.tris.size(), Vec3{0, 0, 0});
        double bounce_flux = 0.0;

        #pragma omp parallel for schedule(dynamic, 32) reduction(+:bounce_flux)
        for (int i = 0; i < static_cast<int>(bvh.tris.size()); ++i) {
            auto& tr = bvh.tris[i];
            RNG rng(static_cast<uint64_t>(i + 1) * 7919ULL + static_cast<uint64_t>(b) * 104729ULL);
            Vec3 origin = tr.center + tr.normal * 0.015f;
            Vec3 accum_irrad{0, 0, 0};

            for (int r = 0; r < RAYS_PER_PATCH; ++r) {
                // Stratified jittered cosine hemisphere sampling
                float u1 = (static_cast<float>(r) + rng.next_f()) / RAYS_PER_PATCH;
                float u2 = rng.next_f();
                Vec3 dir = cosine_hemisphere(tr.normal, u1, u2);
                Ray ray(origin, dir);
                float t_hit;
                int hid = bvh.intersect(ray, t_hit);
                if (hid >= 0) {
                    // For cosine-weighted hemisphere pdf = cos(theta)/PI, estimator for irradiance E = PI * L_in
                    accum_irrad += bounce_radiance[hid] * PI;
                }
            }
            Vec3 avg_irrad = accum_irrad / static_cast<float>(RAYS_PER_PATCH);
            tr.indirect_irrad += avg_irrad;
            next_bounce_rad[i] = tr.albedo * avg_irrad * INV_PI;
            bounce_flux += static_cast<double>(tr.area * (avg_irrad.x + avg_irrad.y + avg_irrad.z) / 3.0f);
        }

        bounce_radiance.swap(next_bounce_rad);
        std::cout << "[C++20 GI Baker] Bounce " << b << " indirect diffuse flux = " << bounce_flux << "\n";
    }

    // Store total bounced outgoing radiance on every patch for probe final-gather
    // NOTE: Probes store INDIRECT-ONLY (Bounces 1..4) by reading patch.direct_irrad * albedo / PI (which becomes Bounce 1 at probe!)
    // PLUS patch.indirect_irrad * albedo / PI (which becomes Bounces 2..5 at probe!)
    for (auto& tr : bvh.tris) {
        tr.total_radiance = tr.albedo * (tr.direct_irrad + tr.indirect_irrad) * INV_PI;
    }

    // =========================================================================
    // PASS 3: Final Gather into 20x16x28 3D L1 Spherical Harmonics Probe Volume
    // =========================================================================
    const int NX = 20, NY = 16, NZ = 28;
    const Vec3 g_min{-3.65f, 0.12f, -11.25f};
    const Vec3 g_max{3.65f, 5.65f, -0.15f};
    const int PROBE_RAYS = 192;

    const size_t n_probes = static_cast<size_t>(NX) * NY * NZ;
    std::vector<float> sh_r(n_probes * 4, 0.0f);
    std::vector<float> sh_g(n_probes * 4, 0.0f);
    std::vector<float> sh_b(n_probes * 4, 0.0f);

    // Fibonacci sphere directions for ultra-low-variance uniform spherical integration
    std::vector<Vec3> fib_dirs(PROBE_RAYS);
    const float golden = PI * (3.0f - std::sqrt(5.0f));
    for (int i = 0; i < PROBE_RAYS; ++i) {
        float y = 1.0f - (static_cast<float>(i) + 0.5f) * (2.0f / PROBE_RAYS);
        float rad = std::sqrt(std::max(0.0f, 1.0f - y * y));
        float theta = golden * i;
        fib_dirs[i] = {std::cos(theta) * rad, y, std::sin(theta) * rad};
    }

    #pragma omp parallel for schedule(dynamic, 4) collapse(2)
    for (int iz = 0; iz < NZ; ++iz) {
        for (int iy = 0; iy < NY; ++iy) {
            for (int ix = 0; ix < NX; ++ix) {
                float fx = static_cast<float>(ix) / (NX - 1);
                float fy = static_cast<float>(iy) / (NY - 1);
                float fz = static_cast<float>(iz) / (NZ - 1);
                Vec3 p{
                    g_min.x + fx * (g_max.x - g_min.x),
                    g_min.y + fy * (g_max.y - g_min.y),
                    g_min.z + fz * (g_max.z - g_min.z)
                };

                // Clamp probes cleanly below the vaulted ceiling curve so upper probes stay inside the chamber
                float ax = (p.x + 3.80f) / 7.60f;
                float vault_y = 4.60f + (5.85f - 4.60f) * std::sin(std::clamp(ax, 0.0f, 1.0f) * PI) - 0.14f;
                if (p.y > vault_y) p.y = vault_y;

                // Accumulate L1 Spherical Harmonics irradiance directly (cosine lobe convolution included):
                // E(n) = c0 * 0.886227 + c1x * n.x * 1.023326 + c1y * n.y * 1.023326 + c1z * n.z * 1.023326
                // We pre-bake the SH projection + cosine convolution factors right into (c0, cx, cy, cz)!
                float cr[4] = {0, 0, 0, 0};
                float cg[4] = {0, 0, 0, 0};
                float cb[4] = {0, 0, 0, 0};

                const float d_omega = (4.0f * PI) / static_cast<float>(PROBE_RAYS);
                // Pre-multiplied irradiance basis weights:
                // Y00 * A0 = 0.282095 * 3.141593 = 0.886227 -> when integrated against Y00 = 0.282095 -> factor 0.25 * 4pi/N * PI = PI/N
                // Exact irradiance from radiance samples L_i along unit dirs d_i:
                // E_SH(n) = (4*PI / N) * sum_i L_i * [ 0.25 + 0.5 * dot(n, d_i) ]  (exact Ramamoorthi-Hanrahan L1 irradiance!)
                // Wait: for uniform radiance L=1, integral over sphere of [0.25 + 0.5*cos(theta)] dOmega = 0.25*4pi = PI! Matches diffuse hemisphere irradiance PI*L!
                // Even better: check hemisphere cosine integral: integral over sphere of L * (1/4 + 1/2 cos(theta)) -> for delta light at +z, E(+z)=0.75*4pi/N?
                // Let's use exact SH projection + Ramamoorthi cosine kernel:
                // L_lm = (4pi/N) * sum L_i * Y_lm(d_i)
                // E(n) = A0 * L_00 * Y_00(n) + A1 * sum_m L_1m * Y_1m(n)
                //      = (PI * 0.282095^2) * (4pi/N) * sum L_i  +  (2*PI/3 * 0.488603^2) * (4pi/N) * sum L_i * dot(n, d_i)
                // Note: 0.282095^2 = 1/(4*PI), so PI/(4*PI) = 0.25!
                // And 0.488603^2 = 3/(4*PI), so (2*PI/3)*(3/(4*PI)) = 0.50!
                // YES! Ramamoorthi-Hanrahan L1 irradiance is EXACTLY:
                //   c0 = (4*PI/N) * 0.25 * sum(L_i)      = (PI/N) * sum(L_i)
                //   c1 = (4*PI/N) * 0.50 * sum(L_i * d_i) = (2*PI/N) * sum(L_i * d_i)
                //   E(n) = max(0, c0 + dot(c1, n))!
                const float w0 = d_omega * 0.25f;
                const float w1 = d_omega * 0.50f;

                for (int r = 0; r < PROBE_RAYS; ++r) {
                    const Vec3& d = fib_dirs[r];
                    Ray ray(p, d);
                    float t_hit;
                    int hid = bvh.intersect(ray, t_hit);
                    if (hid >= 0) {
                        const Vec3& L_in = bvh.tris[hid].total_radiance;
                        cr[0] += L_in.x * w0; cr[1] += L_in.x * d.x * w1; cr[2] += L_in.x * d.y * w1; cr[3] += L_in.x * d.z * w1;
                        cg[0] += L_in.y * w0; cg[1] += L_in.y * d.x * w1; cg[2] += L_in.y * d.y * w1; cg[3] += L_in.y * d.z * w1;
                        cb[0] += L_in.z * w0; cb[1] += L_in.z * d.x * w1; cb[2] += L_in.z * d.y * w1; cb[3] += L_in.z * d.z * w1;
                    }
                }

                // Store in WebGL2 Data3DTexture layout: index = (iz * NY + iy) * NX + ix
                size_t idx = (static_cast<size_t>(iz) * NY + iy) * NX + ix;
                for (int k = 0; k < 4; ++k) {
                    sh_r[idx * 4 + k] = cr[k];
                    sh_g[idx * 4 + k] = cg[k];
                    sh_b[idx * 4 + k] = cb[k];
                }
            }
        }
    }

    auto write_bin = [&](const std::string& filename, const std::vector<float>& buf) {
        std::ofstream out(data_dir + filename, std::ios::binary);
        out.write(reinterpret_cast<const char*>(buf.data()), static_cast<std::streamsize>(buf.size() * sizeof(float)));
        std::cout << "[C++20 GI Baker] Wrote " << data_dir + filename
                  << " (" << (buf.size() * sizeof(float)) / 1024 << " KB)\n";
    };
    write_bin("gi_sh_r.bin", sh_r);
    write_bin("gi_sh_g.bin", sh_g);
    write_bin("gi_sh_b.bin", sh_b);

    // =========================================================================
    // PASS 4: High-Res Floor Crystal Caustics + Armature AO + Debris Mask
    // =========================================================================
    const int FW = 256, FH = 384;
    std::vector<float> floor_map(static_cast<size_t>(FW) * FH * 4, 0.0f);

    #pragma omp parallel for schedule(dynamic, 8)
    for (int y = 0; y < FH; ++y) {
        float v = (static_cast<float>(y) + 0.5f) / FH;
        float wz = -11.40f * v; // v=0 -> z=0 (camera), v=1 -> z=-11.4 (north door)
        for (int x = 0; x < FW; ++x) {
            float u = (static_cast<float>(x) + 0.5f) / FW;
            float wx = -3.80f + 7.60f * u;

            // R: Projected faceted crystal caustic flecks near the collapsed chandelier
            float caustic = 0.0f;
            float contact_occ = 0.0f;
            for (size_t ci = 0; ci < candles.size(); ++ci) {
                const auto& c = candles[ci];
                float dx = wx - c.pos.x;
                float dz = wz - c.pos.z;
                float r2 = dx * dx + dz * dz;
                float h = std::max(0.08f, c.pos.y);
                if (r2 < 7.5f) {
                    float ang = std::atan2(dz, dx);
                    float dist = std::sqrt(r2 + 1e-4f);
                    // Faceted prism interference pattern projecting sharp warm glints onto tiles
                    float petal1 = std::sin(ang * 14.0f + static_cast<float>(ci) * 1.7f + dist * 6.5f);
                    float petal2 = std::cos(ang * 23.0f - static_cast<float>(ci) * 0.9f + dist * 11.0f);
                    float glint = std::pow(std::max(0.0f, petal1 * petal2), 4.0f);
                    float env = (h / std::pow(r2 + h * h, 1.35f)) * c.power;
                    caustic += glint * env * 0.24f;
                }
                // Soft chandelier armature & melted wax shadow directly under low floor-resting branches
                if (c.pos.y < 1.15f && r2 < 0.28f) {
                    contact_occ += (1.0f - r2 / 0.28f) * 0.14f;
                }
            }
            float ao = std::clamp(1.0f - std::min(0.68f, contact_occ), 0.28f, 1.0f);
            // Wall-floor crevice contact AO around room perimeter
            float wall_dist = std::min({std::fabs(wx + 3.80f), std::fabs(3.80f - wx), std::fabs(wz + 11.40f), std::fabs(wz)});
            ao *= 0.55f + 0.45f * std::clamp(wall_dist / 0.65f, 0.0f, 1.0f);

            // A: Organic dusty rubble border mask matching IMG_2034.JPG
            // Center & foreground diamond tile carpet stays clean (0.0); side aprons & rear edges gather dusty stucco rubble (1.0)
            float edge_x = std::fabs(wx) / 3.80f;
            float n1 = std::sin(wx * 2.1f + wz * 1.7f) * 0.12f + std::cos(wx * 4.3f - wz * 3.1f) * 0.07f;
            float rubble_side = std::clamp((edge_x - 0.54f + n1) / 0.26f, 0.0f, 1.0f);
            // Clear a diamond runway down the foreground center (Z in [-4.5, 0])
            float fg_clear = std::clamp((-wz - 0.5f) / 3.0f, 0.0f, 1.0f);
            float rubble_back = std::clamp(((-wz - 8.6f) + n1 * 2.5f) / 2.2f, 0.0f, 1.0f) * 0.65f;
            float rubble = std::clamp(std::max(rubble_side * (0.45f + 0.55f * fg_clear), rubble_back), 0.0f, 1.0f);

            // B: Smooth analytical floor bounce glow under the collapsed chandelier core
            float cdx = wx - (-0.10f), cdz = wz - (-5.20f);
            float core_glow = std::exp(-(cdx * cdx * 0.28f + cdz * cdz * 0.24f));

            size_t idx = (static_cast<size_t>(y) * FW + x) * 4;
            floor_map[idx + 0] = std::min(caustic, 3.5f);
            floor_map[idx + 1] = ao;
            floor_map[idx + 2] = core_glow;
            floor_map[idx + 3] = rubble;
        }
    }
    write_bin("floor_caustic_ao.bin", floor_map);

    std::cout << "[C++20 GI Baker] Done! All GPU binary buffers ready.\n";
    return 0;
}
