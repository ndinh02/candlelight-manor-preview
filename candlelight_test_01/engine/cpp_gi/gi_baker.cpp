// Candlelight Manor — Native C++20 Multi-Bounce Diffuse GI Baker
// SAH-BVH Raytracer + 4-Bounce Monte Carlo Radiosity + 3D L1-SH Irradiance Probe Volume
// + Floor Crystal Caustic & Armature Contact AO Map
// Zero external dependencies. Compile: g++ -O3 -std=c++20 -fopenmp gi_baker.cpp -o gi_baker
//
//   gi_baker                                   the old single 34x16x28 volume, Float32, written to engine/data/
//   gi_baker --room zone_d [--room zone_e]     one probe grid per room (sizes from gi_chunks in the spec), all doors
//   gi_baker --room all                        shut, half-float, written to engine/data/gi/<room>_sh_{r,g,b,dyn}.bin
//   options: --spec <scene_spec.json>  --format f16|f32  --proxies <dir with <room>_gi.obj>

#include <algorithm>
#include <array>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <filesystem>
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
    bool is_occluder_only = false;
    Vec3 direct_irrad{0, 0, 0};
    Vec3 indirect_irrad{0, 0, 0};
    Vec3 total_radiance{0, 0, 0};
    Vec3 emit{0, 0, 0}; // what it gives off by itself: only the sky behind the glasshouse's panes
    // Dedicated dynamic hearth GI channel (Zone B fireplace 4-bounce irradiance)
    float hearth_direct = 0.0f;
    float hearth_indirect = 0.0f;
    float hearth_radiance = 0.0f;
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
    bool is_spot = false;
    Vec3 spot_dir{0, -1, 0};
    float cos_inner = 0.62f;
    float cos_outer = 0.12f;
    bool is_hearth = false;
};

// Realistic Planckian fire blackbody tint (1800K-2400K deep flame orange-amber)
Vec3 kelvin_to_fire_rgb(float kelvin) {
    float t = std::clamp((kelvin - 1750.0f) / 650.0f, 0.0f, 1.0f);
    return {
        1.00f,
        0.34f + 0.20f * t,
        0.055f + 0.085f * t
    };
}

// Helper to parse [x, y, z] starting from a key in JSON string
bool parse_vec3_after(const std::string& s, size_t start, const std::string& key, Vec3& out, size_t& end_pos, size_t limit = std::string::npos) {
    size_t fp = s.find(key, start);
    if (fp == std::string::npos || fp >= limit) return false;
    size_t b0 = s.find('[', fp);
    size_t b1 = s.find(']', b0);
    if (b0 == std::string::npos || b1 == std::string::npos) return false;
    std::string arr = s.substr(b0 + 1, b1 - b0 - 1);
    float fx = 0, fy = 0, fz = 0;
    std::sscanf(arr.c_str(), "%f , %f , %f", &fx, &fy, &fz);
    out = {fx, fy, fz};
    end_pos = b1 + 1;
    return true;
}

float parse_float_near(const std::string& s, size_t start, const std::string& key, float fallback, size_t window = 350) {
    size_t kp = s.find(key, start);
    if (kp != std::string::npos && kp < start + window) {
        size_t col = s.find(':', kp);
        if (col != std::string::npos) {
            float val = fallback;
            std::sscanf(s.c_str() + col + 1, "%f", &val);
            return val;
        }
    }
    return fallback;
}

/** A slit of moonlight: parallel light through a small opening. Same geometry as moonMask() in shaders.js. */
struct MoonSlit {
    bool on = false;
    Vec3 pos, dir, side, up, flux;
    float half_w = 0, half_h = 0, reach = 0;
    Vec3 at(const Vec3& p, const Vec3& n) const {
        float ndotl = -dot(n, dir);
        if (!on || ndotl <= 0.0f) return {};
        Vec3 rel = p - pos;
        float along = dot(rel, dir);
        if (along < 0.0f || along > reach || std::fabs(dot(rel, side)) > half_w || std::fabs(dot(rel, up)) > half_h) return {};
        return flux * ndotl;
    }
};

/** Moonlight through a glasshouse: every ray that leaves the room by its roof, or by its west wall above the sill, sees the moon. */
struct MoonGlass {
    bool on = false;
    Vec3 dir, flux, sky, lo, hi;
    float sill = 1.0f;
    /** Metres from p back to the glass, or -1 when that way out is wall. */
    float glass(const Vec3& p) const {
        if (!on || p.x < lo.x || p.x > hi.x || p.z < lo.z || p.z > hi.z) return -1.0f;
        const Vec3 d = dir * -1.0f;
        float tx = d.x < 0 ? (lo.x - p.x) / d.x : 1e9f, ty = (hi.y - p.y) / d.y;
        float tz = d.z < 0 ? (lo.z - p.z) / d.z : d.z > 0 ? (hi.z - p.z) / d.z : 1e9f;
        float t = std::min(tx, std::min(ty, tz));
        if (t == tz || (t == tx && p.y + d.y * t < sill)) return -1.0f;
        return t;
    }
};

struct SceneLights {
    std::vector<CandleLight> zone_a_candles;
    std::vector<CandleLight> all_static;
    std::vector<CandleLight> hearth;
    MoonSlit moon;
    MoonGlass glass;
};

// Parse all Zone A, Zone B, and Zone C emitters from scene_spec.json
SceneLights load_all_lights_from_json(const std::string& path) {
    std::ifstream f(path);
    if (!f) {
        std::cerr << "ERROR: cannot open " << path << "\n";
        std::exit(1);
    }
    std::stringstream ss;
    ss << f.rdbuf();
    std::string s = ss.str();

    SceneLights lights;

    // 1. Zone A collapsed chandelier candles
    size_t zb_pos = s.find("\"zone_b_lights\"");
    size_t limit_a = (zb_pos != std::string::npos) ? zb_pos : s.size();
    size_t pos = s.find("\"candles\"");
    if (pos != std::string::npos && pos < limit_a) {
        while (true) {
            Vec3 fp;
            size_t next_p = pos;
            if (!parse_vec3_after(s, pos, "\"flame_pos\"", fp, next_p, limit_a)) break;
            float kelvin = parse_float_near(s, next_p, "\"kelvin\"", 1950.0f);
            float power = parse_float_near(s, next_p, "\"power\"", 1.0f);
            CandleLight cl;
            cl.pos = fp;
            cl.power = power;
            cl.emission = kelvin_to_fire_rgb(kelvin) * (power * 0.42f);
            lights.zone_a_candles.push_back(cl);
            lights.all_static.push_back(cl);
            pos = next_p;
        }
    }

    // 2. Zone B lights (6-arm brass chandelier, hearth fire, banker lamp)
    if (zb_pos != std::string::npos) {
        size_t zc_pos = s.find("\"zone_c_lights\"", zb_pos);
        size_t limit_b = (zc_pos != std::string::npos) ? zc_pos : s.size();

        size_t ch_pos = s.find("\"chandelier_candles\"", zb_pos);
        size_t he_pos = s.find("\"hearth_emitters\"", zb_pos);
        size_t bl_pos = s.find("\"banker_lamp\"", zb_pos);

        if (ch_pos != std::string::npos && ch_pos < limit_b) {
            size_t p = ch_pos;
            size_t end_ch = (he_pos != std::string::npos && he_pos < limit_b) ? he_pos : limit_b;
            while (true) {
                Vec3 fp;
                size_t next_p = p;
                if (!parse_vec3_after(s, p, "\"flame_pos\"", fp, next_p, end_ch)) break;
                float kelvin = parse_float_near(s, next_p, "\"kelvin\"", 2320.0f, 180);
                float power = parse_float_near(s, next_p, "\"power\"", 1.35f, 220);
                CandleLight cl;
                cl.pos = fp;
                cl.power = power;
                cl.emission = kelvin_to_fire_rgb(kelvin) * (power * 0.55f);
                lights.all_static.push_back(cl);
                p = next_p;
            }
        }

        if (he_pos != std::string::npos && he_pos < limit_b) {
            size_t p = he_pos;
            size_t end_he = (bl_pos != std::string::npos && bl_pos < limit_b) ? bl_pos : limit_b;
            while (true) {
                Vec3 fp;
                size_t next_p = p;
                if (!parse_vec3_after(s, p, "\"pos\"", fp, next_p, end_he)) break;
                float kelvin = parse_float_near(s, next_p, "\"kelvin\"", 1900.0f, 180);
                float power = parse_float_near(s, next_p, "\"power\"", 3.6f, 220);
                CandleLight cl;
                cl.pos = fp;
                cl.power = power;
                cl.emission = kelvin_to_fire_rgb(kelvin) * (power * 0.85f);
                cl.is_hearth = true;
                lights.hearth.push_back(cl);
                p = next_p;
            }
        }

        if (bl_pos != std::string::npos && bl_pos < limit_b) {
            Vec3 bp;
            size_t next_p = bl_pos;
            if (parse_vec3_after(s, bl_pos, "\"pos\"", bp, next_p, limit_b)) {
                float kelvin = parse_float_near(s, next_p, "\"kelvin\"", 2380.0f, 200);
                float power = parse_float_near(s, next_p, "\"power\"", 2.4f, 240);
                CandleLight cl;
                cl.pos = bp;
                cl.power = power;
                cl.emission = kelvin_to_fire_rgb(kelvin) * (power * 0.85f);
                cl.is_spot = true;
                cl.spot_dir = {0.0f, -1.0f, 0.0f};
                cl.cos_inner = 0.62f;
                cl.cos_outer = 0.12f;
                lights.all_static.push_back(cl);
            }
        }

        // 3. Zone C lights (beaded fringed pendant lamp + parlor accent candle)
        if (zc_pos != std::string::npos) {
            size_t pl_pos = s.find("\"pendant_lamp\"", zc_pos);
            size_t al_pos = s.find("\"accent_lamp\"", zc_pos);
            if (pl_pos != std::string::npos) {
                Vec3 pp;
                size_t next_p = pl_pos;
                if (parse_vec3_after(s, pl_pos, "\"pos\"", pp, next_p, s.size())) {
                    float kelvin = parse_float_near(s, next_p, "\"kelvin\"", 2280.0f, 180);
                    float power = parse_float_near(s, next_p, "\"power\"", 3.8f, 220);
                    CandleLight cl;
                    cl.pos = pp;
                    cl.power = power;
                    cl.emission = kelvin_to_fire_rgb(kelvin) * (power * 0.80f);
                    lights.all_static.push_back(cl);
                }
            }
            if (al_pos != std::string::npos) {
                Vec3 ap;
                size_t next_p = al_pos;
                if (parse_vec3_after(s, al_pos, "\"pos\"", ap, next_p, s.size())) {
                    float kelvin = parse_float_near(s, next_p, "\"kelvin\"", 2050.0f, 180);
                    float power = parse_float_near(s, next_p, "\"power\"", 1.65f, 220);
                    CandleLight cl;
                    cl.pos = ap;
                    cl.power = power;
                    cl.emission = kelvin_to_fire_rgb(kelvin) * (power * 0.70f);
                    lights.all_static.push_back(cl);
                }
            }
        }
    }
    return lights;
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
    add_quad_grid(tris, {lo.x, lo.y, hi.z}, {hi.x, lo.y, hi.z}, {hi.x, hi.y, hi.z}, {lo.x, hi.y, hi.z}, sub, sub, albedo);
    add_quad_grid(tris, {hi.x, lo.y, lo.z}, {lo.x, lo.y, lo.z}, {lo.x, hi.y, lo.z}, {hi.x, hi.y, lo.z}, sub, sub, albedo);
    add_quad_grid(tris, {lo.x, lo.y, lo.z}, {lo.x, lo.y, hi.z}, {lo.x, hi.y, hi.z}, {lo.x, hi.y, lo.z}, sub, sub, albedo);
    add_quad_grid(tris, {hi.x, lo.y, hi.z}, {hi.x, lo.y, lo.z}, {hi.x, hi.y, lo.z}, {hi.x, hi.y, hi.z}, sub, sub, albedo);
    add_quad_grid(tris, {lo.x, hi.y, hi.z}, {hi.x, hi.y, hi.z}, {hi.x, hi.y, lo.z}, {lo.x, hi.y, lo.z}, sub, sub, albedo);
    add_quad_grid(tris, {lo.x, lo.y, lo.z}, {hi.x, lo.y, lo.z}, {hi.x, lo.y, hi.z}, {lo.x, lo.y, hi.z}, sub, sub, albedo);
}

void build_manor_geometry(std::vector<Triangle>& tris) {
    // =========================================================================
    // ZONE A — Grand Baroque Frescoed Hall: X in [-3.80, +3.80], Z in [-11.40, 0.00]
    // =========================================================================
    const float W = 3.80f;
    const float L = -11.40f;
    const float H = 4.60f;
    const float H_APEX = 5.85f;

    const Vec3 alb_floor{0.31f, 0.25f, 0.18f};
    const Vec3 alb_fresco{0.52f, 0.43f, 0.30f};
    const Vec3 alb_vault{0.46f, 0.37f, 0.26f};
    const Vec3 alb_pilaster{0.44f, 0.41f, 0.32f};
    const Vec3 alb_door_dark{0.14f, 0.10f, 0.07f};
    const Vec3 alb_shutter{0.34f, 0.28f, 0.21f};
    const Vec3 alb_gold_urn{0.62f, 0.46f, 0.20f};

    // Zone A Floor & West/North/South walls
    add_quad_grid(tris, {-W, 0, 0}, {W, 0, 0}, {W, 0, L}, {-W, 0, L}, 16, 24, alb_floor);
    add_quad_grid(tris, {-W, 0, 0}, {-W, 0, L}, {-W, H, L}, {-W, H, 0}, 20, 10, alb_fresco);
    add_quad_grid(tris, {-W, 0, L}, {W, 0, L}, {W, H, L}, {-W, H, L}, 14, 10, alb_fresco);
    add_quad_grid(tris, {W, 0, 0}, {-W, 0, 0}, {-W, H, 0}, {W, H, 0}, 12, 8, alb_fresco);

    // Zone A East Wall (X = +3.80, facing -X) WITH OPEN DOORWAY PORTAL at Z in [-9.80, -8.60], Y in [0, 2.58]
    add_quad_grid(tris, {W, 0, -8.60f}, {W, 0, 0.0f}, {W, H, 0.0f}, {W, H, -8.60f}, 14, 10, alb_fresco);
    add_quad_grid(tris, {W, 0, L}, {W, 0, -9.80f}, {W, H, -9.80f}, {W, H, L}, 4, 10, alb_fresco);
    add_quad_grid(tris, {W, 2.58f, -9.80f}, {W, 2.58f, -8.60f}, {W, H, -8.60f}, {W, H, -9.80f}, 3, 5, alb_fresco);

    // Vaulted Baroque Ceiling + Lunettes
    const int vault_segs = 14;
    const int vault_z = 20;
    for (int s = 0; s < vault_segs; ++s) {
        float a0 = static_cast<float>(s) / vault_segs;
        float a1 = static_cast<float>(s + 1) / vault_segs;
        float x0 = -W + 2.0f * W * a0;
        float x1 = -W + 2.0f * W * a1;
        float y0 = H + (H_APEX - H) * std::sin(a0 * PI);
        float y1 = H + (H_APEX - H) * std::sin(a1 * PI);
        add_quad_grid(tris, {x0, y0, L}, {x1, y1, L}, {x1, y1, 0}, {x0, y0, 0}, 1, vault_z, alb_vault);
        add_quad_grid(tris, {x0, H, L}, {x1, H, L}, {x1, y1, L}, {x0, y0, L}, 1, 2, alb_vault);
        add_quad_grid(tris, {x1, H, 0}, {x0, H, 0}, {x0, y0, 0}, {x1, y1, 0}, 1, 2, alb_vault);
    }

    // Pilasters, Cornice, Rear Doors, West Doorway, Hearths & Urns
    const float pil_z[4] = {-0.60f, -4.15f, -7.70f, -10.85f};
    for (float pz : pil_z) {
        add_box(tris, {-W, 0.0f, pz - 0.28f}, {-W + 0.24f, H, pz + 0.28f}, alb_pilaster, 2);
        add_box(tris, {W - 0.24f, 0.0f, pz - 0.28f}, {W, H, pz + 0.28f}, alb_pilaster, 2);
    }
    add_box(tris, {-1.45f, 0.0f, L}, {-1.02f, H, L + 0.24f}, alb_pilaster, 2);
    add_box(tris, {1.02f, 0.0f, L}, {1.45f, H, L + 0.24f}, alb_pilaster, 2);
    add_box(tris, {-W, 4.42f, L}, {-W + 0.30f, 4.64f, 0.0f}, alb_pilaster, 2);
    add_box(tris, {W - 0.30f, 4.42f, L}, {W, 4.64f, 0.0f}, alb_pilaster, 2);
    add_box(tris, {-W, 4.42f, L}, {W, 4.64f, L + 0.30f}, alb_pilaster, 2);
    add_box(tris, {-0.95f, 0.0f, L}, {0.95f, 3.28f, L + 0.08f}, alb_shutter, 2);
    add_box(tris, {-W, 0.0f, -9.85f}, {-W + 0.14f, 2.65f, -8.55f}, alb_door_dark, 2);
    add_box(tris, {-W, 0.0f, -3.40f}, {-W + 0.22f, 1.45f, -1.60f}, alb_pilaster, 2);
    add_box(tris, {W - 0.22f, 0.0f, -3.40f}, {W, 1.45f, -1.60f}, alb_pilaster, 2);
    add_box(tris, {-W + 0.05f, 1.65f, -2.85f}, {-W + 0.35f, 2.55f, -2.15f}, alb_gold_urn, 2);
    add_box(tris, {W - 0.35f, 1.65f, -2.85f}, {W - 0.05f, 2.55f, -2.15f}, alb_gold_urn, 2);

    // Doorway Portal Reveal between Zone A (X=3.80) and Zone B (X=4.04)
    const Vec3 alb_walnut{0.24f, 0.15f, 0.09f};
    add_quad_grid(tris, {3.80f, 0.0f, -8.60f}, {4.04f, 0.0f, -8.60f}, {4.04f, 0.0f, -9.80f}, {3.80f, 0.0f, -9.80f}, 2, 4, alb_walnut);
    add_quad_grid(tris, {3.80f, 2.58f, -9.80f}, {4.04f, 2.58f, -9.80f}, {4.04f, 2.58f, -8.60f}, {3.80f, 2.58f, -8.60f}, 2, 4, alb_walnut);
    add_quad_grid(tris, {3.80f, 0.0f, -9.80f}, {4.04f, 0.0f, -9.80f}, {4.04f, 2.58f, -9.80f}, {3.80f, 2.58f, -9.80f}, 2, 4, alb_walnut);
    add_quad_grid(tris, {4.04f, 0.0f, -8.60f}, {3.80f, 0.0f, -8.60f}, {3.80f, 2.58f, -8.60f}, {4.04f, 2.58f, -8.60f}, 2, 4, alb_walnut);

    // =========================================================================
    // ZONE B — Dark Mahogany Library Study: X in [4.04, 9.84], Z in [-11.40, -5.20], Y in [0, 3.70]
    // =========================================================================
    const float BX0 = 4.04f, BX1 = 9.84f, BZ0 = -11.40f, BZ1 = -5.20f, BH = 3.70f;
    const Vec3 alb_hardwood{0.28f, 0.18f, 0.11f};
    const Vec3 alb_rug{0.34f, 0.14f, 0.11f};
    const Vec3 alb_books{0.30f, 0.20f, 0.13f};
    const Vec3 alb_limestone{0.58f, 0.50f, 0.39f};
    const Vec3 alb_ceiling_b{0.26f, 0.18f, 0.12f};
    const Vec3 alb_desk_leather{0.16f, 0.22f, 0.14f};

    // Floor + Persian Rug + Ceiling
    add_quad_grid(tris, {BX0, 0, BZ1}, {BX1, 0, BZ1}, {BX1, 0, BZ0}, {BX0, 0, BZ0}, 12, 12, alb_hardwood);
    add_quad_grid(tris, {5.25f, 0.01f, -6.00f}, {8.65f, 0.01f, -6.00f}, {8.65f, 0.01f, -10.50f}, {5.25f, 0.01f, -10.50f}, 6, 8, alb_rug);
    add_quad_grid(tris, {BX0, BH, BZ0}, {BX1, BH, BZ0}, {BX1, BH, BZ1}, {BX0, BH, BZ1}, 10, 10, alb_ceiling_b);

    // Zone B West Wall (X = 4.04, facing +X) with OPEN DOORWAY at Z in [-9.80, -8.60], Y in [0, 2.58]
    add_quad_grid(tris, {BX0, 0, BZ1}, {BX0, 0, -8.60f}, {BX0, BH, -8.60f}, {BX0, BH, BZ1}, 6, 6, alb_walnut);
    add_quad_grid(tris, {BX0, 0, -9.80f}, {BX0, 0, BZ0}, {BX0, BH, BZ0}, {BX0, BH, -9.80f}, 4, 6, alb_walnut);
    add_quad_grid(tris, {BX0, 2.58f, -8.60f}, {BX0, 2.58f, -9.80f}, {BX0, BH, -9.80f}, {BX0, BH, -8.60f}, 3, 3, alb_walnut);

    // Zone B North Wall (Z = -11.40, facing +Z) & East Wall (X = 9.84, facing -X)
    add_quad_grid(tris, {BX0, 0, BZ0}, {BX1, 0, BZ0}, {BX1, BH, BZ0}, {BX0, BH, BZ0}, 12, 8, alb_walnut);
    add_quad_grid(tris, {BX1, 0, BZ0}, {BX1, 0, BZ1}, {BX1, BH, BZ1}, {BX1, BH, BZ0}, 12, 8, alb_books);

    // Zone B South Archway Wall (Z = -5.20) separating Zone B & Zone C, with grand open arch X in [4.70, 8.60], Y in [0, 3.25]
    add_quad_grid(tris, {4.70f, 0, BZ1}, {BX0, 0, BZ1}, {BX0, BH, BZ1}, {4.70f, BH, BZ1}, 2, 6, alb_walnut);
    add_quad_grid(tris, {BX1, 0, BZ1}, {8.60f, 0, BZ1}, {8.60f, BH, BZ1}, {BX1, BH, BZ1}, 3, 6, alb_walnut);
    add_quad_grid(tris, {8.60f, 3.25f, BZ1}, {4.70f, 3.25f, BZ1}, {4.70f, BH, BZ1}, {8.60f, BH, BZ1}, 6, 2, alb_walnut);

    // Zone B Hero Obstacles/Reflectors (Bookcases, Limestone Fireplace Surround, Mahogany Writing Desk)
    add_box(tris, {BX1 - 0.38f, 0.0f, BZ0 + 0.1f}, {BX1, 3.55f, BZ1 - 0.1f}, alb_books, 2);
    add_box(tris, {7.15f, 0.0f, BZ0}, {BX1 - 0.38f, 3.55f, BZ0 + 0.38f}, alb_books, 2);
    // Tudor Limestone Fireplace piers & mantel (leaving hearth opening X in [5.40, 6.52], Y in [0, 1.00] open!)
    add_box(tris, {5.08f, 0.0f, BZ0}, {5.40f, 1.48f, BZ0 + 0.44f}, alb_limestone, 2);
    add_box(tris, {6.52f, 0.0f, BZ0}, {6.84f, 1.48f, BZ0 + 0.44f}, alb_limestone, 2);
    add_box(tris, {5.05f, 1.02f, BZ0}, {6.87f, 1.50f, BZ0 + 0.48f}, alb_limestone, 2);
    // Mahogany Twin-Pedestal Writing Desk (X=6.95, Z=-8.25)
    add_box(tris, {6.02f, 0.0f, -8.71f}, {7.88f, 0.78f, -7.79f}, alb_desk_leather, 2);

    // =========================================================================
    // ZONE C — Walnut-Paneled Parlor Alcove: X in [4.04, 9.24], Z in [-5.20, 0.00], Y in [0, 3.65]
    // =========================================================================
    const float CX0 = 4.04f, CX1 = 9.24f, CZ0 = -5.20f, CZ1 = 0.00f, CH = 3.65f;
    const Vec3 alb_velvet{0.46f, 0.34f, 0.24f};
    const Vec3 alb_portrait{0.50f, 0.40f, 0.28f};

    // Floor + Crimson Rug + Coffered Ceiling
    add_quad_grid(tris, {CX0, 0, CZ1}, {CX1, 0, CZ1}, {CX1, 0, CZ0}, {CX0, 0, CZ0}, 10, 10, alb_hardwood);
    add_quad_grid(tris, {4.85f, 0.01f, -0.80f}, {8.45f, 0.01f, -0.80f}, {8.45f, 0.01f, -4.40f}, {4.85f, 0.01f, -4.40f}, 6, 6, alb_rug);
    add_quad_grid(tris, {CX0, CH, CZ0}, {CX1, CH, CZ0}, {CX1, CH, CZ1}, {CX0, CH, CZ1}, 8, 8, alb_ceiling_b);

    // Zone C Walls (West X=4.04, East X=9.24 with velvet drapery, South Z=0.00 with oil portrait, North Z=-5.20 archway)
    add_quad_grid(tris, {CX0, 0, CZ1}, {CX0, 0, CZ0}, {CX0, CH, CZ0}, {CX0, CH, CZ1}, 10, 8, alb_walnut);
    add_quad_grid(tris, {CX1, 0, CZ0}, {CX1, 0, CZ1}, {CX1, CH, CZ1}, {CX1, CH, CZ0}, 10, 8, alb_velvet);
    add_quad_grid(tris, {CX1, 0, CZ1}, {CX0, 0, CZ1}, {CX0, CH, CZ1}, {CX1, CH, CZ1}, 10, 8, alb_portrait);
    // North archway jambs facing into Zone C (+Z)
    add_quad_grid(tris, {CX0, 0, CZ0}, {4.70f, 0, CZ0}, {4.70f, CH, CZ0}, {CX0, CH, CZ0}, 2, 6, alb_walnut);
    add_quad_grid(tris, {8.60f, 0, CZ0}, {CX1, 0, CZ0}, {CX1, CH, CZ0}, {8.60f, CH, CZ0}, 2, 6, alb_walnut);
    add_quad_grid(tris, {4.70f, 3.25f, CZ0}, {8.60f, 3.25f, CZ0}, {8.60f, CH, CZ0}, {4.70f, CH, CZ0}, 6, 2, alb_walnut);
}

std::string read_text(const std::string& path) {
    std::ifstream f(path);
    if (!f) { std::cerr << "ERROR: cannot open " << path << "\n"; std::exit(1); }
    std::stringstream ss;
    ss << f.rdbuf();
    return ss.str();
}

struct Room {
    std::string id;
    Vec3 lo, hi;
    float wall_h = 0;
    int nx = 0, ny = 0, nz = 0;
    Vec3 g_lo, g_hi;
    bool dynamic = false;
};

/** Every built room, from rooms[] and gi_chunks{} in the spec. */
std::vector<Room> load_rooms(const std::string& s) {
    std::vector<Room> out;
    size_t from = s.find("\"rooms\": [\n    {"), end = s.find("\"portals\": ["), chunks = s.find("\"gi_chunks\"");
    if (from == std::string::npos || chunks == std::string::npos) return out;
    for (size_t p = from; (p = s.find("\"id\": \"", p)) != std::string::npos && p < end; ++p) {
        Room r;
        size_t a = p + 7, next = std::min(s.find("\"id\": \"", a), end), e;
        r.id = s.substr(a, s.find('"', a) - a);
        std::string body = s.substr(p, next - p);
        if (body.find("\"enabled\": false") != std::string::npos) continue;
        parse_vec3_after(body, 0, "\"min\"", r.lo, e);
        parse_vec3_after(body, 0, "\"max\"", r.hi, e);
        r.wall_h = parse_float_near(body, 0, "\"wall_height\"", r.hi.y, body.size());
        size_t c = s.find("\"" + r.id + "\"", chunks);
        if (c == std::string::npos) continue;
        r.nx = static_cast<int>(parse_float_near(s, c, "\"nx\"", 0));
        r.ny = static_cast<int>(parse_float_near(s, c, "\"ny\"", 0));
        r.nz = static_cast<int>(parse_float_near(s, c, "\"nz\"", 0));
        parse_vec3_after(s, c, "\"min\"", r.g_lo, e);
        parse_vec3_after(s, c, "\"max\"", r.g_hi, e);
        size_t d = s.find("\"dynamic\"", c);
        r.dynamic = s.compare(s.find(':', d) + 2, 4, "true") == 0;
        out.push_back(r);
    }
    return out;
}

/** The emitters of Wings 2 and 3. Unlike Wing 1's they are baked at the strength the engine draws them at. */
void load_wing2_lights(const std::string& s, SceneLights& lights) {
    auto fires = [&](const std::string& zone, const std::string& until, bool hearth) {
        size_t p = s.find("\"" + zone + "\""), end = until.empty() ? s.size() : s.find("\"" + until + "\"", p);
        size_t moon = s.find("\"moon_slit\"", p);
        end = std::min(end, moon);
        size_t fixed = s.find("\"desk_lamp\"", p);
        Vec3 pos;
        for (size_t next; p < end && parse_vec3_after(s, p, "\"pos\"", pos, next, end); p = next) {
            CandleLight cl;
            cl.pos = pos;
            cl.power = parse_float_near(s, next, "\"power\"", 1.0f);
            cl.emission = kelvin_to_fire_rgb(parse_float_near(s, next, "\"kelvin\"", 2050.0f)) * cl.power;
            if (hearth && next < fixed) { cl.power /= 1.85f; lights.hearth.push_back(cl); } // pass 1 multiplies hearths by 1.85
            else lights.all_static.push_back(cl);
        }
    };
    fires("zone_d_lights", "zone_e_lights", false);
    fires("zone_e_lights", "zone_f_lights", true);
    fires("zone_f_lights", "zone_g_lights", false);
    fires("zone_g_lights", "zone_h_lights", false);
    fires("zone_h_lights", "zone_i_lights", false);
    fires("zone_i_lights", "", false);
    if (size_t q = s.find("\"moon_glass\""), w; q != std::string::npos) {
        MoonGlass& k = lights.glass;
        Vec3 rgb;
        k.on = parse_vec3_after(s, q, "\"dir\"", k.dir, w) && parse_vec3_after(s, q, "\"rgb\"", rgb, w);
        k.dir = normalize(k.dir);
        k.sill = parse_float_near(s, q, "\"sill\"", 1.0f, 700);
        k.flux = rgb * (3.2f * parse_float_near(s, q, "\"power\"", 0.4f, 700));
        k.sky = rgb * parse_float_near(s, q, "\"sky\"", 0.05f, 700);
        for (const Room& r : load_rooms(s)) if (r.id == "zone_h") { k.lo = r.lo; k.hi = r.hi; }
    }
    size_t m = s.find("\"moon_slit\""), e;
    if (m == std::string::npos) return;
    MoonSlit& k = lights.moon;
    Vec3 rgb;
    k.on = parse_vec3_after(s, m, "\"pos\"", k.pos, e) && parse_vec3_after(s, m, "\"dir\"", k.dir, e) && parse_vec3_after(s, m, "\"rgb\"", rgb, e);
    k.dir = normalize(k.dir);
    k.side = normalize(cross(k.dir, {0, 1, 0}));
    k.up = cross(k.side, k.dir);
    k.half_w = parse_float_near(s, m, "\"half_width\"", 0.1f);
    k.half_h = parse_float_near(s, m, "\"half_height\"", 0.4f);
    k.reach = parse_float_near(s, m, "\"reach\"", 7.0f);
    k.flux = rgb * (3.2f * parse_float_near(s, m, "\"power\"", 0.2f, 700)); // 3.2 as in evalStudyParlorLights
}

/** Mean linear reflectance of a texture set, for `usemtl` names in a proxy. A manifest entry may give its own `albedo_rgb`. */
Vec3 material_albedo(const std::string& manifest, const std::string& name) {
    static const std::vector<std::pair<const char*, Vec3>> known = {
        {"baroque_fresco_wall", {0.52f, 0.43f, 0.30f}}, {"fresco_vault_ceiling", {0.46f, 0.37f, 0.26f}}, {"aged_stucco_rubble", {0.40f, 0.34f, 0.26f}},
        {"carved_limestone_ashlar", {0.48f, 0.42f, 0.33f}}, {"diamond_stone_floor", {0.31f, 0.25f, 0.18f}}, {"dark_walnut_boiserie", {0.17f, 0.10f, 0.06f}},
        {"aged_hardwood_planks", {0.24f, 0.15f, 0.09f}}, {"antique_bookshelf_spines", {0.24f, 0.15f, 0.10f}}, {"persian_rug_crimson", {0.30f, 0.10f, 0.08f}},
        {"tufted_oxblood_leather", {0.22f, 0.09f, 0.06f}}, {"champagne_velvet_fabric", {0.46f, 0.34f, 0.24f}}, {"vintage_damask_green", {0.16f, 0.17f, 0.11f}},
        {"baroque_ormolu_texture", {0.62f, 0.46f, 0.20f}}, {"patinated_antique_brass", {0.40f, 0.29f, 0.14f}}, {"patinated_dark_bronze", {0.12f, 0.10f, 0.07f}},
    };
    Vec3 rgb;
    size_t at = manifest.find("\"" + name + "\""), e;
    if (at != std::string::npos && parse_vec3_after(manifest, at, "\"albedo_rgb\"", rgb, e, std::min(manifest.size(), manifest.find('}', at)))) return rgb;
    for (const auto& [k, v] : known) if (name == k) return v;
    std::cerr << "[C++20 GI Baker] no albedo for material " << name << ", using grey\n";
    return {0.35f, 0.30f, 0.24f};
}

/** Wavefront .obj: v, f (triangles or fans; v, v/vt, v/vt/vn, negative indices) and usemtl. False when there is no such file. */
bool load_obj_proxy(const std::string& path, const std::string& manifest, std::vector<Triangle>& tris) {
    std::ifstream f(path);
    if (!f) return false;
    std::vector<Vec3> v;
    Vec3 albedo{0.35f, 0.30f, 0.24f};
    size_t before = tris.size();
    for (std::string line; std::getline(f, line);) {
        std::istringstream in(line);
        std::string op;
        in >> op;
        if (op == "v") { Vec3 p; in >> p.x >> p.y >> p.z; v.push_back(p); }
        else if (op == "usemtl") { std::string name; in >> name; albedo = material_albedo(manifest, name); }
        else if (op == "f") {
            std::vector<Vec3> poly;
            for (std::string tok; in >> tok;) {
                int i = std::atoi(tok.c_str());
                i = i < 0 ? static_cast<int>(v.size()) + i : i - 1;
                if (i >= 0 && i < static_cast<int>(v.size())) poly.push_back(v[i]);
            }
            for (size_t k = 2; k < poly.size(); ++k) {
                Triangle tr;
                tr.v0 = poly[0]; tr.v1 = poly[k - 1]; tr.v2 = poly[k];
                Vec3 cr = cross(tr.v1 - tr.v0, tr.v2 - tr.v0);
                tr.area = 0.5f * length(cr);
                tr.normal = normalize(cr);
                tr.center = (tr.v0 + tr.v1 + tr.v2) * (1.0f / 3.0f);
                tr.albedo = albedo;
                if (tr.area > 1e-6f) tris.push_back(tr);
            }
        }
    }
    std::cout << "[C++20 GI Baker] " << path << ": " << tris.size() - before << " triangles\n";
    return true;
}

/** A Wing 3 room: its shell, and what is big enough to matter in it. */
void build_wing3_shell(const Room& r, const MoonGlass& glass, std::vector<Triangle>& tris) {
    const Vec3 stone{0.38f, 0.34f, 0.27f}, basalt{0.11f, 0.105f, 0.10f}, paving{0.26f, 0.225f, 0.17f}, iron{0.10f, 0.085f, 0.07f}, wood{0.17f, 0.10f, 0.06f};
    const bool g = r.id == "zone_g", h = r.id == "zone_h";
    const float x0 = r.lo.x, x1 = r.hi.x, z0 = r.lo.z, z1 = r.hi.z, top = r.wall_h;
    const int nx = static_cast<int>((x1 - x0) / 0.4f), nz = static_cast<int>((z1 - z0) / 0.4f), ny = static_cast<int>(top / 0.4f);
    auto pane = [&](Vec3 a, Vec3 b, Vec3 c, Vec3 d, int u, int v) { // glass: next to no albedo, and the night sky behind it
        size_t from = tris.size();
        add_quad_grid(tris, a, b, c, d, u, v, {0.04f, 0.04f, 0.04f});
        for (size_t i = from; i < tris.size(); ++i) tris[i].emit = glass.sky;
    };
    add_quad_grid(tris, {x0, 0, z1}, {x1, 0, z1}, {x1, 0, z0}, {x0, 0, z0}, nx, nz, h ? basalt : paving);
    if (h) {
        add_quad_grid(tris, {x0, 0, z1}, {x0, 0, z0}, {x0, glass.sill, z0}, {x0, glass.sill, z1}, nz, 3, stone);
        pane({x0, glass.sill, z1}, {x0, glass.sill, z0}, {x0, top, z0}, {x0, top, z1}, nz, ny - 2);
        pane({x0, top, z0}, {x1, top, z0}, {x1, top, z1}, {x0, top, z1}, nx, nz);
    } else add_quad_grid(tris, {x0, 0, z1}, {x0, 0, z0}, {x0, top, z0}, {x0, top, z1}, nz, ny, stone);
    add_quad_grid(tris, {x1, 0, z0}, {x1, 0, z1}, {x1, top, z1}, {x1, top, z0}, nz, ny, stone);
    add_quad_grid(tris, {x0, 0, z0}, {x1, 0, z0}, {x1, top, z0}, {x0, top, z0}, nx, ny, stone);
    add_quad_grid(tris, {x1, 0, z1}, {x0, 0, z1}, {x0, top, z1}, {x1, top, z1}, nx, ny, stone);
    if (g) { // the ceiling stops at the cupola, which goes up two metres more
        const float cx = (x0 + x1) * 0.5f, cz = (z0 + z1) * 0.5f, R = 2.1f, H = r.hi.y;
        auto lid = [&](float a, float b, float c, float d) { add_quad_grid(tris, {a, top, c}, {b, top, c}, {b, top, d}, {a, top, d}, std::max(2, int((b - a) / 0.5f)), std::max(2, int((d - c) / 0.5f)), stone); };
        lid(x0, cx - R, z0, z1); lid(cx + R, x1, z0, z1); lid(cx - R, cx + R, z0, cz - R); lid(cx - R, cx + R, cz + R, z1);
        add_quad_grid(tris, {cx - R, H, cz - R}, {cx + R, H, cz - R}, {cx + R, H, cz + R}, {cx - R, H, cz + R}, 8, 8, stone);
        add_quad_grid(tris, {cx - R, top, cz + R}, {cx - R, top, cz - R}, {cx - R, H, cz - R}, {cx - R, H, cz + R}, 8, 4, stone);
        add_quad_grid(tris, {cx + R, top, cz - R}, {cx + R, top, cz + R}, {cx + R, H, cz + R}, {cx + R, H, cz - R}, 8, 4, stone);
        add_quad_grid(tris, {cx - R, top, cz - R}, {cx + R, top, cz - R}, {cx + R, H, cz - R}, {cx - R, H, cz - R}, 8, 4, stone);
        add_quad_grid(tris, {cx + R, top, cz + R}, {cx - R, top, cz + R}, {cx - R, H, cz + R}, {cx + R, H, cz + R}, 8, 4, stone);
        for (float sx : {-1.0f, 1.0f}) for (float sz : {-1.0f, 1.0f}) add_box(tris, {cx + sx * 2.55f - 0.27f, 0, cz + sz * 2.20f - 0.27f}, {cx + sx * 2.55f + 0.27f, top, cz + sz * 2.20f + 0.27f}, stone);
        add_box(tris, {-3.10f, 0.0f, -18.38f}, {-0.50f, 2.9f, -17.75f}, iron);
    } else if (h) {
        add_box(tris, {-13.15f, 0.80f, -13.45f}, {-12.10f, 0.88f, -12.35f}, wood);
        add_box(tris, {-11.90f, 0.0f, -17.05f}, {-9.02f, 0.34f, -15.50f}, basalt);
    } else {
        add_quad_grid(tris, {x0, top, z0}, {x1, top, z0}, {x1, top, z1}, {x0, top, z1}, nx, nz, stone);
        add_box(tris, {6.72f, 0.0f, -15.37f}, {7.38f, 1.0f, -14.71f}, stone);
        add_box(tris, {x1 - 0.40f, 0.0f, -16.60f}, {x1, 2.6f, -12.60f}, wood);
    }
}

/** A Wing 2 room as a closed box (every door shut) with its big furniture. Only used when there is no proxy for it. */
void build_wing2_shell(const Room& r, std::vector<Triangle>& tris) {
    const Vec3 stone{0.40f, 0.35f, 0.27f}, slabs{0.27f, 0.23f, 0.17f}, plaster{0.50f, 0.44f, 0.34f}, wood{0.17f, 0.10f, 0.06f}, planks{0.22f, 0.14f, 0.08f};
    const bool e = r.id == "zone_e";
    const Vec3 wall = e ? Vec3{0.44f, 0.37f, 0.27f} : r.id == "zone_f" ? plaster : stone;
    const float x0 = r.lo.x, x1 = r.hi.x, z0 = r.lo.z, z1 = r.hi.z, h = r.wall_h;
    const int nx = std::max(4, static_cast<int>((x1 - x0) / 0.4f)), nz = std::max(4, static_cast<int>((z1 - z0) / 0.4f)), ny = std::max(4, static_cast<int>(h / 0.4f));
    add_quad_grid(tris, {x0, 0, z1}, {x1, 0, z1}, {x1, 0, z0}, {x0, 0, z0}, nx, nz, e ? planks : slabs);
    add_quad_grid(tris, {x0, 0, z1}, {x0, 0, z0}, {x0, h, z0}, {x0, h, z1}, nz, ny, wall);
    add_quad_grid(tris, {x1, 0, z0}, {x1, 0, z1}, {x1, h, z1}, {x1, h, z0}, nz, ny, wall);
    const float top = r.hi.y;
    add_quad_grid(tris, {x0, 0, z0}, {x1, 0, z0}, {x1, top, z0}, {x0, top, z0}, nx, ny, wall);
    add_quad_grid(tris, {x1, 0, z1}, {x0, 0, z1}, {x0, top, z1}, {x1, top, z1}, nx, ny, wall);
    // Ceiling: flat, or a barrel vault springing from the wall tops.
    const int arc = top > h + 0.01f ? 8 : 1;
    for (int i = 0; i < arc; ++i) {
        auto at = [&](int k) {
            float a = PI * static_cast<float>(k) / arc;
            return arc == 1 ? Vec3(k ? x1 : x0, h, 0) : Vec3((x0 + x1) * 0.5f - std::cos(a) * (x1 - x0) * 0.5f, h + std::sin(a) * (top - h), 0);
        };
        Vec3 a = at(i), b = at(i + 1);
        add_quad_grid(tris, {a.x, a.y, z0}, {b.x, b.y, z0}, {b.x, b.y, z1}, {a.x, a.y, z1}, arc == 1 ? nx : 1, nz, e ? wood : wall);
    }
    if (e) {
        add_box(tris, {-10.55f, 0.0f, -1.72f}, {-8.65f, 0.78f, -1.02f}, wood);
        add_box(tris, {-8.35f, 0.0f, -2.35f}, {-7.50f, 0.55f, -1.30f}, wood);
    } else if (r.id == "zone_f") {
        add_box(tris, {-13.34f, 0.80f, -11.38f}, {-11.14f, 0.90f, -10.62f}, wood);
        add_box(tris, {-9.35f, 0.78f, -8.90f}, {-8.65f, 0.86f, -7.50f}, wood);
        for (float y : {0.45f, 0.95f, 1.45f, 1.95f}) add_box(tris, {-13.42f, y - 0.03f, -10.40f}, {-13.02f, y, -7.90f}, wood);
    }
}

// IEEE 754 binary16, rounded to nearest. Values too small for it become 0.
uint16_t to_half(float value) {
    uint32_t x;
    std::memcpy(&x, &value, 4);
    uint32_t sign = (x >> 16) & 0x8000u;
    int32_t exp = static_cast<int32_t>((x >> 23) & 0xffu) - 112;
    uint32_t man = x & 0x7fffffu;
    if (exp >= 31) return static_cast<uint16_t>(sign | 0x7bffu);
    if (exp <= 0) {
        if (exp < -10) return static_cast<uint16_t>(sign);
        man |= 0x800000u;
        uint32_t shift = static_cast<uint32_t>(14 - exp);
        return static_cast<uint16_t>(sign | ((man + (1u << (shift - 1))) >> shift));
    }
    return static_cast<uint16_t>(sign | std::min(0x7bffu, (static_cast<uint32_t>(exp) << 10) + ((man + 0x1000u) >> 13)));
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

int main(int argc, char** argv) {
    std::string spec_path = "candlelight_test_01/engine/data/scene_spec.json", format, proxies;
    std::vector<std::string> wanted;
    for (int i = 1; i < argc; ++i) {
        std::string a = argv[i];
        if (i + 1 >= argc) { std::cerr << "ERROR: " << a << " needs a value\n"; return 1; }
        std::string v = argv[++i];
        if (a == "--spec") spec_path = v;
        else if (a == "--room") wanted.push_back(v);
        else if (a == "--format" && (v == "f16" || v == "f32")) format = v;
        else if (a == "--proxies") proxies = v;
        else { std::cerr << "ERROR: unknown option " << a << " " << v << "\n"; return 1; }
    }
    const bool chunked = !wanted.empty();
    const bool half = format.empty() ? chunked : format == "f16";
    const std::filesystem::path spec_dir = std::filesystem::path(spec_path).parent_path();
    const std::string data_dir = (spec_dir / "").string();
    auto lights = load_all_lights_from_json(spec_path);
    std::vector<Room> rooms;
    if (chunked) {
        const std::string text = read_text(spec_path);
        rooms = load_rooms(text);
        load_wing2_lights(text, lights);
        if (proxies.empty()) proxies = (spec_dir / "../../assets/blender_src/proxies").string();
        for (const auto& w : wanted) {
            if (w != "all" && std::none_of(rooms.begin(), rooms.end(), [&](const Room& r) { return r.id == w; })) {
                std::cerr << "ERROR: the spec has no built room called " << w << "\n";
                return 1;
            }
        }
    }
    std::cout << "[C++20 GI Baker] Loaded " << lights.zone_a_candles.size() << " Zone A candles, "
              << (lights.all_static.size() - lights.zone_a_candles.size()) << " Zone B/C static lights, "
              << lights.hearth.size() << " dynamic hearth emitters\n";

    BVH bvh;
    build_manor_geometry(bvh.tris);
    if (chunked) {
        const auto manifest_path = spec_dir / "../../textures/material_manifest.json";
        const std::string manifest = std::filesystem::exists(manifest_path) ? read_text(manifest_path.string()) : "";
        for (const Room& r : rooms) {
            if (r.id <= "zone_c") continue; // Wing 1 keeps its hand-built shell
            if (load_obj_proxy(proxies + "/" + r.id + "_gi.obj", manifest, bvh.tris)) continue;
            if (r.id <= "zone_f") build_wing2_shell(r, bvh.tris); else build_wing3_shell(r, lights.glass, bvh.tris);
        }
    }
    bvh.build();
    std::cout << "[C++20 GI Baker] Built 3-zone SAH-BVH over " << bvh.tris.size()
              << " architectural patches (" << bvh.nodes.size() << " BVH nodes)\n";

    // =========================================================================
    // PASS 1: Direct Illumination on Every Patch (Static Channel + Hearth Channel)
    // =========================================================================
    double total_direct_energy = 0.0;
    double total_hearth_energy = 0.0;
    #pragma omp parallel for schedule(dynamic, 32) reduction(+:total_direct_energy, total_hearth_energy)
    for (int i = 0; i < static_cast<int>(bvh.tris.size()); ++i) {
        auto& tr = bvh.tris[i];
        Vec3 irrad{0, 0, 0};
        Vec3 origin = tr.center + tr.normal * 0.015f;

        for (const auto& c : lights.all_static) {
            Vec3 to_l = c.pos - origin;
            float dist2 = dot(to_l, to_l);
            float dist = std::sqrt(dist2);
            Vec3 dir = to_l / (dist + 1e-6f);
            float ndotl = dot(tr.normal, dir);
            if (ndotl <= 0.0f) continue;

            float spot_atten = 1.0f;
            if (c.is_spot) {
                float cd = dot(dir * -1.0f, c.spot_dir);
                spot_atten = std::clamp((cd - c.cos_outer) / (c.cos_inner - c.cos_outer), 0.0f, 1.0f);
                if (spot_atten <= 0.001f) continue;
            }

            Ray sr(origin, dir);
            if (bvh.occluded(sr, dist - 0.03f)) continue;

            float atten = spot_atten / (dist2 + 0.025f);
            irrad += c.emission * (ndotl * atten);
        }
        if (lights.moon.on) { // the beam is narrower than a patch, so average it over the patch
            RNG rng(static_cast<uint64_t>(i) * 31ULL + 17ULL);
            const int N = 64;
            Vec3 sum;
            for (int k = 0; k < N; ++k) {
                float a = std::sqrt(rng.next_f()), b = rng.next_f();
                Vec3 p = tr.v0 * (1 - a) + tr.v1 * (a * (1 - b)) + tr.v2 * (a * b) + tr.normal * 0.015f;
                Vec3 e = lights.moon.at(p, tr.normal);
                if (e.z <= 0.0f || bvh.occluded(Ray(p, lights.moon.dir * -1.0f), dot(p - lights.moon.pos, lights.moon.dir) - 0.10f)) continue;
                sum += e;
            }
            irrad += sum / static_cast<float>(N);
        }
        if (float t = lights.glass.glass(origin), c = -dot(tr.normal, lights.glass.dir); t > 0.05f && c > 0.0f
            && !bvh.occluded(Ray(origin, lights.glass.dir * -1.0f), t - 0.05f)) irrad += lights.glass.flux * c;
        tr.direct_irrad = irrad;
        tr.total_radiance = tr.albedo * irrad * INV_PI + tr.emit;
        total_direct_energy += static_cast<double>(tr.area * (irrad.x + irrad.y + irrad.z) / 3.0f);

        // Dedicated Hearth Fire Direct Channel
        float h_irrad = 0.0f;
        for (const auto& h : lights.hearth) {
            Vec3 to_l = h.pos - origin;
            float dist2 = dot(to_l, to_l);
            float dist = std::sqrt(dist2);
            Vec3 dir = to_l / (dist + 1e-6f);
            float ndotl = dot(tr.normal, dir);
            if (ndotl <= 0.0f) continue;
            Ray sr(origin, dir);
            if (bvh.occluded(sr, dist - 0.03f)) continue;
            float atten = 1.0f / (dist2 + 0.045f);
            h_irrad += (h.power * 1.85f) * (ndotl * atten);
        }
        tr.hearth_direct = h_irrad;
        float avg_alb = (tr.albedo.x * 0.55f + tr.albedo.y * 0.35f + tr.albedo.z * 0.10f);
        tr.hearth_radiance = avg_alb * h_irrad * INV_PI;
        total_hearth_energy += static_cast<double>(tr.area * h_irrad);
    }
    std::cout << "[C++20 GI Baker] Bounce 0: static flux = " << total_direct_energy
              << ", hearth flux = " << total_hearth_energy << "\n";

    // =========================================================================
    // PASS 2: 4-Bounce Monte Carlo Diffuse Radiosity Transfer (Both Channels!)
    // =========================================================================
    const int NUM_BOUNCES = 4;
    const int RAYS_PER_PATCH = 96;
    std::vector<Vec3> bounce_radiance(bvh.tris.size());
    std::vector<float> bounce_hearth(bvh.tris.size());
    for (size_t i = 0; i < bvh.tris.size(); ++i) {
        bounce_radiance[i] = bvh.tris[i].total_radiance;
        bounce_hearth[i] = bvh.tris[i].hearth_radiance;
    }

    for (int b = 1; b <= NUM_BOUNCES; ++b) {
        std::vector<Vec3> next_bounce_rad(bvh.tris.size(), Vec3{0, 0, 0});
        std::vector<float> next_bounce_hearth(bvh.tris.size(), 0.0f);
        double bounce_flux = 0.0;

        #pragma omp parallel for schedule(dynamic, 32) reduction(+:bounce_flux)
        for (int i = 0; i < static_cast<int>(bvh.tris.size()); ++i) {
            auto& tr = bvh.tris[i];
            RNG rng(static_cast<uint64_t>(i + 1) * 7919ULL + static_cast<uint64_t>(b) * 104729ULL);
            Vec3 origin = tr.center + tr.normal * 0.015f;
            Vec3 accum_irrad{0, 0, 0};
            float accum_hearth = 0.0f;

            for (int r = 0; r < RAYS_PER_PATCH; ++r) {
                float u1 = (static_cast<float>(r) + rng.next_f()) / RAYS_PER_PATCH;
                float u2 = rng.next_f();
                Vec3 dir = cosine_hemisphere(tr.normal, u1, u2);
                Ray ray(origin, dir);
                float t_hit;
                int hid = bvh.intersect(ray, t_hit);
                if (hid >= 0) {
                    accum_irrad += bounce_radiance[hid] * PI;
                    accum_hearth += bounce_hearth[hid] * PI;
                }
            }
            Vec3 avg_irrad = accum_irrad / static_cast<float>(RAYS_PER_PATCH);
            float avg_hearth = accum_hearth / static_cast<float>(RAYS_PER_PATCH);
            tr.indirect_irrad += avg_irrad;
            tr.hearth_indirect += avg_hearth;
            next_bounce_rad[i] = tr.albedo * avg_irrad * INV_PI;
            float avg_alb = (tr.albedo.x * 0.55f + tr.albedo.y * 0.35f + tr.albedo.z * 0.10f);
            next_bounce_hearth[i] = avg_alb * avg_hearth * INV_PI;
            bounce_flux += static_cast<double>(tr.area * (avg_irrad.x + avg_irrad.y + avg_irrad.z) / 3.0f);
        }

        bounce_radiance.swap(next_bounce_rad);
        bounce_hearth.swap(next_bounce_hearth);
        std::cout << "[C++20 GI Baker] Bounce " << b << " indirect diffuse flux = " << bounce_flux << "\n";
    }

    for (auto& tr : bvh.tris) {
        tr.total_radiance = tr.albedo * (tr.direct_irrad + tr.indirect_irrad) * INV_PI + tr.emit;
        float avg_alb = (tr.albedo.x * 0.55f + tr.albedo.y * 0.35f + tr.albedo.z * 0.10f);
        tr.hearth_radiance = avg_alb * (tr.hearth_direct + tr.hearth_indirect) * INV_PI;
    }

    // =========================================================================
    // PASS 3: Final Gather into 34x16x28 3D L1-SH Probe Volume (Static + Hearth)
    // =========================================================================
    const int PROBE_RAYS = chunked ? 512 : 192;
    if (chunked) std::filesystem::create_directories(data_dir + "gi");
    auto write_bin = [&](const std::string& filename, const std::vector<float>& buf) {
        std::ofstream out(data_dir + filename, std::ios::binary);
        size_t bytes = buf.size() * (half ? 2 : 4);
        if (half) {
            std::vector<uint16_t> h(buf.size());
            std::transform(buf.begin(), buf.end(), h.begin(), to_half);
            out.write(reinterpret_cast<const char*>(h.data()), static_cast<std::streamsize>(bytes));
        } else out.write(reinterpret_cast<const char*>(buf.data()), static_cast<std::streamsize>(bytes));
        if (!out) { std::cerr << "ERROR: could not write " << data_dir + filename << "\n"; std::exit(1); }
        std::cout << "[C++20 GI Baker] Wrote " << data_dir + filename << " (" << bytes / 1024 << " KB)\n";
    };
    bool want_floor = !chunked;
    if (!chunked) {
        Room whole;
        whole.nx = 34; whole.ny = 16; whole.nz = 28;
        whole.g_lo = {-3.70f, 0.12f, -11.30f};
        whole.g_hi = {9.74f, 5.65f, -0.10f};
        whole.dynamic = true;
        rooms.push_back(whole);
    }
    for (const Room& room : rooms) {
    if (chunked && std::find(wanted.begin(), wanted.end(), room.id) == wanted.end() && std::find(wanted.begin(), wanted.end(), "all") == wanted.end()) continue;
    want_floor |= room.id == "zone_a";
    const int NX = room.nx, NY = room.ny, NZ = room.nz;
    const Vec3 g_min = room.g_lo, g_max = room.g_hi;

    const size_t n_probes = static_cast<size_t>(NX) * NY * NZ;
    std::vector<float> sh_r(n_probes * 4, 0.0f);
    std::vector<float> sh_g(n_probes * 4, 0.0f);
    std::vector<float> sh_b(n_probes * 4, 0.0f);
    std::vector<float> sh_hearth(n_probes * 4, 0.0f);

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

                if (p.x < -3.92f) { // Wing 2: under the vault, and out of the furniture
                    float ax = std::clamp((p.x - room.lo.x) / (room.hi.x - room.lo.x), 0.0f, 1.0f);
                    float dome = std::sqrt(std::max(0.0f, 1.0f - (2 * ax - 1) * (2 * ax - 1)));
                    p.y = std::min(p.y, room.wall_h + (room.hi.y - room.wall_h) * dome - 0.12f);
                } else {
                // Push probes cleanly out of the X in [3.80, 4.04] dividing wall unless inside the open doorway!
                bool in_door = (p.z >= -9.75f && p.z <= -8.65f && p.y <= 2.48f);
                if (!in_door && p.x > 3.68f && p.x < 4.16f) {
                    p.x = (p.x < 3.92f) ? 3.66f : 4.18f;
                }

                // Clamp probes cleanly below each zone's ceiling
                if (p.x < 3.92f) {
                    float ax = (p.x + 3.80f) / 7.60f;
                    float vault_y = 4.60f + (5.85f - 4.60f) * std::sin(std::clamp(ax, 0.0f, 1.0f) * PI) - 0.14f;
                    if (p.y > vault_y) p.y = vault_y;
                } else if (p.z <= -5.20f) {
                    if (p.y > 3.54f) p.y = 3.54f;
                    if (p.x > 9.36f) p.x = 9.36f; // stay in front of East bookcase
                } else {
                    if (p.y > 3.48f) p.y = 3.48f;
                    if (p.x > 9.08f) p.x = 9.08f; // stay inside Zone C East wall
                }
                }

                float cr[4] = {0, 0, 0, 0};
                float cg[4] = {0, 0, 0, 0};
                float cb[4] = {0, 0, 0, 0};
                float ch[4] = {0, 0, 0, 0};

                const float d_omega = (4.0f * PI) / static_cast<float>(PROBE_RAYS);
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

                        float H_in = bvh.tris[hid].hearth_radiance;
                        ch[0] += H_in * w0; ch[1] += H_in * d.x * w1; ch[2] += H_in * d.y * w1; ch[3] += H_in * d.z * w1;
                    }
                }

                size_t idx = (static_cast<size_t>(iz) * NY + iy) * NX + ix;
                for (int k = 0; k < 4; ++k) {
                    sh_r[idx * 4 + k] = cr[k];
                    sh_g[idx * 4 + k] = cg[k];
                    sh_b[idx * 4 + k] = cb[k];
                    sh_hearth[idx * 4 + k] = ch[k];
                }
            }
        }
    }

    if (!chunked) {
        write_bin("gi_sh_r.bin", sh_r);
        write_bin("gi_sh_g.bin", sh_g);
        write_bin("gi_sh_b.bin", sh_b);
        write_bin("gi_hearth_sh.bin", sh_hearth);
    } else {
        write_bin("gi/" + room.id + "_sh_r.bin", sh_r);
        write_bin("gi/" + room.id + "_sh_g.bin", sh_g);
        write_bin("gi/" + room.id + "_sh_b.bin", sh_b);
        if (room.dynamic) write_bin("gi/" + room.id + "_sh_dyn.bin", sh_hearth);
        double mean = 0;
        for (size_t i = 0; i < n_probes; ++i) mean += sh_g[i * 4] + sh_hearth[i * 4];
        std::cout << "[C++20 GI Baker] " << room.id << ": mean irradiance " << mean / static_cast<double>(n_probes) << "\n";
    }
    }
    if (!want_floor) return 0;
    const auto& candles = lights.zone_a_candles;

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
