import * as THREE from 'three';

export const NUM_SPEC_CANDLES = 32;
export const NUM_STUDY_LIGHTS = 27; // 0-5 study chandelier, 6-8 hearth, 9 pendant, 10 parlor candle, 11-13 cloister, 14-15 brazier, 16 ledger lamp, 17 atelier,
// 18-19 rotunda braziers, 20 winch lantern, 21-22 glasshouse sconces, 23-25 votives, 26 confession lamp
export const MOON_KEY = 100; // uKeySlotLight when the second shadow cube holds the moon's shadows in the glasshouse
export const NUM_GI_ROOMS = 9;

/** Moonlight through one tall window: parallel light inside a rectangle, with glazing bars. Off (0) all through Wing 1. */
/** Which side of the thick walls a point is on, and whether light gets from one point to another through the doorways. */
const PORTAL_GLSL = /* glsl */ `
uniform vec4 uRegionCuts;    // x of the hall's east and west walls, x of the cloister's west wall, z between safe room and atelier
uniform float uNorthCut;     // z of the long wall that Wing 3 lies behind
uniform vec4 uPortalRect[11]; // wall plane, low edge, high edge, height: ab, ad, de, df, ef, dg, ag, gh, gi, fh, bi (LIT in portals.js)
uniform float uPortalOpen[11];
// 0 hall, 1 study and parlor (one open space), 2 cloister, 3 safe room, 4 atelier, 5 rotunda, 6 glasshouse, 7 reliquary
int regionOf(vec3 p) {
  if (p.z < uNorthCut) return p.x >= uRegionCuts.x ? 7 : p.x >= uRegionCuts.z ? 5 : 6;
  return p.x >= uRegionCuts.x ? 1 : p.x >= uRegionCuts.y ? 0 : p.x >= uRegionCuts.z ? 2 : p.z > uRegionCuts.w ? 3 : 4;
}
/** The doorway between two regions, or -1. Rooms that do not touch share no light. */
int doorBetween(int lo, int hi) {
  if (lo == 0) return hi == 1 ? 0 : hi == 2 ? 1 : hi == 5 ? 6 : -1;
  if (lo == 1) return hi == 7 ? 10 : -1;
  if (lo == 2) return hi <= 4 ? hi - 1 : hi == 5 ? 5 : -1;
  if (lo == 3) return hi == 4 ? 4 : -1;
  if (lo == 4) return hi == 6 ? 9 : -1;
  return lo == 5 ? hi + 1 : -1;
}
float doorwayVisibility(vec3 p, vec3 lPos) {
  int a = regionOf(p), b = regionOf(lPos);
  if (a == b) return 1.0;
  int k = doorBetween(min(a, b), max(a, b));
  if (k < 0) return 0.0;
  float open = uPortalOpen[k];
  if (open < 0.004) return 0.0;
  vec4 r = uPortalRect[k];
  bool inZ = k >= 4 && k != 7 && k != 8; // the wall faces along z
  float dp = (inZ ? p.z : p.x) - r.x, dl = (inZ ? lPos.z : lPos.x) - r.x;
  vec3 hit = mix(p, lPos, dp / (dp - dl));
  float along = inZ ? hit.x : hit.z;
  float edge = r.z - (r.z - r.y) * open; // the doors hang on their low edge, so the gap grows from the high one
  float aVis = smoothstep(edge - 0.06, edge + 0.10, along) * (1.0 - smoothstep(r.z - 0.10, r.z + 0.06, along));
  float yVis = smoothstep(-0.05, 0.05, hit.y) * (1.0 - smoothstep(r.w - 0.10, r.w + 0.06, hit.y));
  return aVis * yVis;
}
`;

const MOON_GLSL = /* glsl */ `
uniform float uMoonEnabled;
uniform vec3 uMoonColor;
uniform vec3 uMoonDir;    // the way the light travels
uniform vec3 uMoonOrigin; // centre of the window
uniform vec3 uMoonExtent; // half width, half height, reach
uniform float uMoonBars;   // 1 for a glazed window, 0 for a bare slit, 2 for the whole glasshouse
uniform vec3 uGlassMin;    // the glasshouse; its west wall is glass above uGlassSill, and so is its roof
uniform vec3 uGlassMax;
uniform float uGlassSill;
/** Follows the ray back to the panes it came through, and leaves the shadows of the glazing bars. */
float glasshouseMask(vec3 p) {
  vec3 D = -uMoonDir;
  float seen = 1.0;
  if (p.x > uGlassMax.x) { // from the rotunda, through its glazed door
    vec4 r = uPortalRect[7];
    vec3 hit = p + D * ((r.x - p.x) / D.x);
    float soft = 0.02 + 0.012 * (p.x - r.x);
    float gap = (r.z - r.y) * 0.5 * uPortalOpen[7]; // its two leaves part in the middle
    seen = (1.0 - smoothstep(gap - soft, gap + soft, abs(hit.z - (r.y + r.z) * 0.5))) * step(0.004, uPortalOpen[7]) * (1.0 - smoothstep(r.w - soft, r.w + soft, hit.y)) * step(p.z, uNorthCut);
    if (seen < 0.002) return 0.0;
    p = hit - vec3(0.13, 0.0, 0.0);
  }
  if (p.x < uGlassMin.x || p.z < uGlassMin.z || p.z > uGlassMax.z) return 0.0;
  vec3 t = (vec3(uGlassMin.x, uGlassMax.y, D.z < 0.0 ? uGlassMin.z : uGlassMax.z) - p) / D;
  float s = min(t.x, min(t.y, t.z));
  if (s == t.z) return 0.0;
  vec3 e = p + D * s;
  bool roof = s == t.y;
  float soft = 0.006 + 0.006 * s; // the moon is half a degree across
  vec2 q = roof ? vec2(e.z - uGlassMin.z, e.x - uGlassMin.x) / vec2(0.68, 1.192) : vec2(e.z - uGlassMin.z, e.y - uGlassSill) / vec2(0.68, 1.0375);
  vec2 g = (0.5 - abs(fract(q) - 0.5)) * vec2(0.68, 1.1);
  vec2 bar = smoothstep(vec2(0.018, 0.022) - soft, vec2(0.018, 0.022) + soft, g);
  float pane = fract(sin(dot(floor(q) + (roof ? 0.0 : 7.0), vec2(12.99, 78.23))) * 43758.5);
  return seen * bar.x * bar.y * (roof ? 1.0 : smoothstep(uGlassSill - soft, uGlassSill + soft, e.y)) * mix(0.62, 1.0, pane); // some panes are dirtier than others
}
float moonMask(vec3 p) {
  if (uMoonBars > 1.5) return glasshouseMask(p);
  vec3 rel = p - uMoonOrigin;
  float along = dot(rel, uMoonDir);
  if (along < 0.0) return 0.0;
  vec3 side = normalize(cross(uMoonDir, vec3(0.0, 1.0, 0.0)));
  vec2 q = vec2(dot(rel, side), dot(rel, cross(side, uMoonDir))) / uMoonExtent.xy;
  float soft = 0.012 + 0.010 * along; // the shadow edge widens with distance
  vec2 edge = 1.0 - smoothstep(vec2(1.0 - soft), vec2(1.0 + soft), abs(q));
  vec2 bar = 0.5 - abs(fract((q * 0.5 + 0.5) * vec2(2.0, 4.0)) - 0.5);
  bar = smoothstep(vec2(0.0), vec2(0.04, 0.06) + soft, bar);
  return edge.x * edge.y * mix(1.0, mix(0.12, 1.0, bar.x * bar.y), uMoonBars) * (1.0 - smoothstep(uMoonExtent.z * 0.8, uMoonExtent.z, along));
}
`;

// =============================================================================
// SHARED GLSL LIGHTING, COOK-TORRANCE GGX BRDF & C++20 4-BOUNCE SH GI LIBRARY
// =============================================================================
const COMMON_LIGHTING_GLSL = /* glsl */ `
precision highp float;
precision highp sampler3D;

#ifndef PI // three's own <common> chunk defines it in the patched MeshPhysicalMaterials
#define PI 3.14159265359
#endif
#define NUM_CANDLES ${NUM_SPEC_CANDLES}
#define NUM_STUDY_LIGHTS ${NUM_STUDY_LIGHTS}
#define NUM_GI_ROOMS ${NUM_GI_ROOMS}

uniform float uTime;
uniform float uGiEnabled;
uniform float uGiIntensity;
uniform int uDebugPass;
uniform vec3 uCameraPos;

// 32 spatially representative Zone A chandelier candle emitters (with live convection flicker)
uniform float uCandlesNear;
uniform vec3 uCandlePos[NUM_CANDLES];
uniform vec3 uCandleCol[NUM_CANDLES];

// Zone B & C emitters (6 study chandelier bulbs + 3 flickering hearth flames + parlor pendant + parlor candle)
uniform vec3 uStudyLightsPos[NUM_STUDY_LIGHTS];
uniform vec3 uStudyLightsCol[NUM_STUDY_LIGHTS];
// Zone B downward brass banker lamp spotlight cone
uniform vec3 uBankerPos;
uniform vec3 uBankerCol;

// Interactive Handheld Candle + Live 1-Bounce Dynamic VPL
uniform float uHandEnabled;
uniform vec3 uHandPos;
uniform vec3 uHandCol;
uniform float uHandSpot;
uniform vec3 uHandDir;
// 1 for the candle (lights all directions); a soft-edged beam for the torch.
float handCone(vec3 p) {
  if (uHandSpot < 0.5) return 1.0;
  vec3 d = p - uHandPos;
  float d2 = dot(d, d), c = dot(d, uHandDir) * inversesqrt(d2 + 1e-6);
  // The lens gathers the light: it fades far more slowly than a bare flame's, and does not burn out what is close by.
  float carry = (d2 + 0.02) / (0.30 * d2 + 1.2);
  return (smoothstep(0.885, 0.975, c) + 0.055 * smoothstep(0.35, 0.93, c) + 0.012) * carry;
}
uniform vec3 uVplPos;
uniform vec3 uVplNormal;
uniform vec3 uVplCol;

// Native C++20 4-Bounce L1-SH 3D Irradiance Probe Volume (34x16x28) + Split Dynamic Hearth GI Channel
uniform sampler3D uGiShR;
uniform sampler3D uGiShG;
uniform sampler3D uGiShB;
uniform sampler3D uGiHearth;
uniform float uHearthFlicker;
uniform int uKeySlotLight; // whose shadows the second cube slot holds just now
uniform vec3 uGiAtlas;                // probes along x, y and z of the whole atlas
uniform vec3 uGiMin[NUM_GI_ROOMS];
uniform vec3 uGiMax[NUM_GI_ROOMS];
uniform vec4 uGiCells[NUM_GI_ROOMS];  // probes along x, y, z, and the first z layer
uniform vec4 uGiPlan[NUM_GI_ROOMS];   // the room's x0, x1, z0, z1
uniform float uGiGain[NUM_GI_ROOMS];

// Revolver muzzle flash: black except for the few hundredths of a second after a shot
uniform vec3 uMuzzlePos;
uniform vec3 uMuzzleCol;
uniform vec3 uTaperPos;
uniform vec3 uTaperCol;

${PORTAL_GLSL}
${MOON_GLSL}

// Real-Time & Pre-Baked Key-Light Shadow Maps (2 samplers). Both static cube maps share one RGBA8 cube, 16 bits
// of depth each: RG = Zone A chandelier (slot 0), BA = Zone C parlor pendant (slot 1).
uniform float uShadowsEnabled;
uniform samplerCube uShadowCube;
uniform sampler2D uShadowSpotAtlas; // left [0..0.5] = Hearth, right [0.5..1.0] = Handheld
uniform mat4 uHearthShadowMat;
uniform mat4 uHandShadowMat;
uniform vec3 uChandelierShadowPos;
uniform vec3 uHearthShadowPos;
uniform vec3 uParlorShadowPos;

float unpackDepth24(vec4 rgba) {
  return dot(rgba.rgb, vec3(1.0, 1.0 / 255.0, 1.0 / 65025.0));
}

float unpackDepth16(vec4 t, float slot) {
  return dot(slot < 0.5 ? t.rg : t.ba, vec2(1.0, 1.0 / 255.0));
}

float shadowIGN(vec2 p) {
  return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
}

const vec2 POISSON_9[9] = vec2[9](
  vec2( 0.000,  0.000),
  vec2(-0.613,  0.627),
  vec2( 0.431,  0.712),
  vec2(-0.842, -0.221),
  vec2( 0.876, -0.145),
  vec2(-0.295, -0.785),
  vec2( 0.352, -0.684),
  vec2(-0.184,  0.342),
  vec2( 0.246, -0.178)
);

float sampleCubeShadowPCF(float slot, vec3 worldPos, vec3 N, vec3 lightPos, float farPlane, float baseRadius, float biasMeters) {
  if (uShadowsEnabled < 0.5) return 1.0;
  vec3 pBias = worldPos + N * 0.024;
  vec3 L = pBias - lightPos;
  float dist = length(L);
  if (dist >= farPlane - 0.1) return 1.0;
  vec3 dir = L / max(dist, 1e-4);
  float NoL = max(dot(N, -dir), 0.0);
  float curD = (dist - (biasMeters + 0.025 * (1.0 - NoL))) / farPlane;

  vec3 up = abs(dir.y) < 0.95 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
  vec3 T = normalize(cross(up, dir));
  vec3 B = cross(dir, T);
  float ang = shadowIGN(gl_FragCoord.xy) * 6.2831853;
  float ca = cos(ang), sa = sin(ang);
  float rad = baseRadius * (0.6 + 0.4 * (dist / farPlane));

  float lit = 0.0;
  for (int i = 0; i < 9; i++) {
    vec2 o = POISSON_9[i];
    vec2 rot = vec2(o.x * ca - o.y * sa, o.x * sa + o.y * ca) * rad;
    vec3 sDir = dir + T * rot.x + B * rot.y;
    float storedD = unpackDepth16(texture(uShadowCube, sDir), slot);
    lit += (curD <= storedD) ? 1.0 : 0.0;
  }
  return lit / 9.0;
}

float sampleSpotShadowPCF(mat4 lightMat, vec2 uBounds, vec3 worldPos, vec3 N, vec3 lightPos, float farPlane, float baseRadius, float biasMeters) {
  if (uShadowsEnabled < 0.5) return 1.0;
  vec3 pBias = worldPos + N * 0.022;
  vec4 sc = lightMat * vec4(pBias, 1.0);
  if (sc.w <= 0.001) return 1.0;
  vec3 ndc = sc.xyz / sc.w;
  vec2 localUv = ndc.xy * 0.5 + 0.5;
  if (localUv.x < 0.01 || localUv.x > 0.99 || localUv.y < 0.01 || localUv.y > 0.99 || ndc.z > 1.0) return 1.0;

  vec3 L = pBias - lightPos;
  float dist = length(L);
  if (dist >= farPlane - 0.1) return 1.0;
  float NoL = max(dot(N, -L / max(dist, 1e-4)), 0.0);
  float curD = (dist - (biasMeters + 0.022 * (1.0 - NoL))) / farPlane;

  float ang = shadowIGN(gl_FragCoord.xy) * 6.2831853;
  float ca = cos(ang), sa = sin(ang);
  // Distance-scaled PCSS-style penumbra widening
  float rad = baseRadius * (0.55 + 0.75 * clamp(dist / farPlane, 0.0, 1.0));
  float halfW = (uBounds.y - uBounds.x);

  float lit = 0.0;
  for (int i = 0; i < 9; i++) {
    vec2 o = POISSON_9[i];
    vec2 rot = vec2(o.x * ca - o.y * sa, o.x * sa + o.y * ca) * rad;
    vec2 suv = clamp(localUv + rot, vec2(0.004), vec2(0.996));
    vec2 atlasUv = vec2(uBounds.x + suv.x * halfW, suv.y);
    float storedD = unpackDepth24(texture(uShadowSpotAtlas, atlasUv));
    lit += (curD <= storedD) ? 1.0 : 0.0;
  }
  return lit / 9.0;
}

float evalDebugKeyShadow(vec3 worldPos, vec3 N, float chShad, float handShad) {
  float keyS = 1.0;
  if (worldPos.x < 3.92) {
    keyS = chShad;
  } else if (worldPos.z < -5.20) {
    float hPcf = sampleSpotShadowPCF(uHearthShadowMat, vec2(0.0, 0.5), worldPos, N, uHearthShadowPos, 10.5, 0.0055, 0.028);
    keyS = mix(0.08, 1.0, hPcf);
  } else {
    float pPcf = sampleCubeShadowPCF(1.0, worldPos, N, uParlorShadowPos, 11.0, 0.028, 0.028);
    keyS = mix(0.10, 1.0, pPcf);
  }
  if (uHandEnabled > 0.5) keyS *= handShad;
  return keyS;
}

// Perturb world normal using tangent-space OpenGL (+Y) normal map via screen-space derivatives
vec3 perturbNormal(vec3 worldPos, vec3 worldN, vec2 uv, vec3 mapN, float strength) {
  vec3 q0 = dFdx(worldPos);
  vec3 q1 = dFdy(worldPos);
  vec2 st0 = dFdx(uv);
  vec2 st1 = dFdy(uv);
  vec3 N = normalize(worldN);
  vec3 q1perp = cross(q1, N);
  vec3 q0perp = cross(N, q0);
  vec3 T = q1perp * st0.x + q0perp * st1.x;
  vec3 B = q1perp * st0.y + q0perp * st1.y;
  float det = max(dot(T, T), dot(B, B));
  float scale = (det == 0.0) ? 0.0 : inversesqrt(det);
  vec3 nLocal = mapN * 2.0 - 1.0;
  nLocal.xy *= strength;
  return normalize(T * (nLocal.x * scale) + B * (nLocal.y * scale) + N * nLocal.z);
}

// GGX Normal Distribution Function
float manorD_GGX(float NoH, float a) {
  float a2 = a * a;
  float d = (NoH * a2 - NoH) * NoH + 1.0;
  return a2 / (PI * d * d + 1e-6);
}

// Height-correlated Smith Geometry Visibility (fast accurate Schlick-GGX)
float V_SmithGGX(float NoV, float NoL, float a) {
  float a2 = a * a;
  float ggxV = NoL * sqrt(NoV * NoV * (1.0 - a2) + a2);
  float ggxL = NoV * sqrt(NoL * NoL * (1.0 - a2) + a2);
  return 0.5 / (ggxV + ggxL + 1e-5);
}

vec3 F_Schlick(float VoH, vec3 F0) {
  float f = pow(clamp(1.0 - VoH, 0.0, 1.0), 5.0);
  return F0 + (1.0 - F0) * f;
}

// Evaluate Cook-Torrance GGX direct + specular for a single point fire emitter (with doorway portal occlusion)
#ifdef MANOR_BRUSHED
// Fine parallel scratches: a highlight smears across them, not along them. Set once a pixel, before any light is added.
vec3 brushT, brushB; // across the scratches, and along them
float brushStretch = 0.0;
#endif
void evalPointBRDF(
  vec3 worldPos, vec3 N, vec3 V, vec3 albedo, float roughness, float metallic, vec3 F0,
  vec3 lightPos, vec3 lightFlux, float softRadius2,
  inout vec3 outDiff, inout vec3 outSpec
) {
  if (lightFlux.r <= 0.0) return; // a lamp switched off for this view
  vec3 Lvec = lightPos - worldPos;
  float dist2 = dot(Lvec, Lvec);
  float invDist = inversesqrt(dist2 + 1e-5);
  vec3 L = Lvec * invDist;
  float rawNoL = dot(N, L);
  #ifdef MANOR_SSS
  if (rawNoL <= -0.28) return;
  #else
  if (rawNoL <= 0.0) return;
  #endif
  // A door hangs in the middle of its wall: each face belongs to the room it looks into, or it shuts out the light in front of it.
  float vis = doorwayVisibility(worldPos + N * 0.14, lightPos);
  if (vis <= 0.001) return;

  float NoL = max(rawNoL, 0.0);
  float atten = vis * exp(-sqrt(dist2) * 0.13) / (dist2 + softRadius2);
  vec3 radiance = lightFlux * atten;

  vec3 H = normalize(V + L);
  float NoV = max(dot(N, V), 1e-4);
  float NoH = max(dot(N, H), 0.0);
  float VoH = max(dot(V, H), 0.0);

  vec3 kD;
  vec3 F = F_Schlick(VoH, F0);
  #ifdef MANOR_SSS
    vec3 wrapK = vec3(0.26, 0.09, 0.045) * MANOR_SSS;
    vec3 diffNoL = clamp((vec3(rawNoL) + wrapK) / (vec3(1.0) + wrapK), 0.0, 1.0);
    kD = (1.0 - F) * (1.0 - metallic);
    outDiff += (kD * albedo / PI) * radiance * diffNoL;
  #else
    kD = (1.0 - F) * (1.0 - metallic);
    outDiff += (kD * albedo / PI) * radiance * NoL;
  #endif
  if (NoL <= 0.0) return;

  float a = max(0.038, roughness * roughness);
  #ifdef MANOR_BRUSHED
    float aT = mix(a, 1.0, brushStretch * brushStretch);
    vec3 dh = vec3(a * dot(brushT, H), aT * dot(brushB, H), aT * a * NoH);
    float w2 = aT * a / max(dot(dh, dh), 1e-9);
    float D = aT * a * w2 * w2 / PI;
    float Vis = min(1.0, 0.5 / max(1e-5, NoL * length(vec3(aT * dot(brushT, V), a * dot(brushB, V), NoV)) + NoV * length(vec3(aT * dot(brushT, L), a * dot(brushB, L), NoL))));
  #else
    float D = manorD_GGX(NoH, a);
    float Vis = V_SmithGGX(NoV, NoL, a);
  #endif
  outSpec += (D * Vis * F) * radiance * NoL;
}

// Evaluate all Zone B (Library Study) & Zone C (Parlor Alcove) direct lights + Banker Lamp spotlight cone
void evalStudyParlorLights(
  vec3 worldPos, vec3 N, vec3 V, vec3 albedo, float roughness, float metallic, vec3 F0,
  inout vec3 outDiff, inout vec3 outSpec
) {
  float hearthShad = 1.0;
#ifndef MANOR_VM
  if (worldPos.x > 3.4 && worldPos.z < -4.2) {
    float hPcf = sampleSpotShadowPCF(uHearthShadowMat, vec2(0.0, 0.5), worldPos, N, uHearthShadowPos, 10.5, 0.0055, 0.028);
    hearthShad = mix(0.08, 1.0, hPcf);
  }
#endif
  float parlorShad = 1.0;
  if (uKeySlotLight == 9 ? (worldPos.x > 3.4 && worldPos.z > -6.0) : regionOf(worldPos) == regionOf(uParlorShadowPos)) {
    float pPcf = sampleCubeShadowPCF(1.0, worldPos, N, uParlorShadowPos, 11.0, 0.028, 0.028);
    parlorShad = mix(0.10, 1.0, pPcf);
  }

  for (int i = 0; i < NUM_STUDY_LIGHTS; i++) {
    float s = 1.0;
    if (i >= 6 && i <= 8) s = hearthShad;
    else if (i == uKeySlotLight || (uKeySlotLight == 14 && i == 15)) s = parlorShad; // the brazier's two flames share one
    // Tighter softRadius2 (0.018) gives strong inverse-square light pools & deep unlit corners like Zone A
    evalPointBRDF(
      worldPos, N, V, albedo, roughness, metallic, F0,
      // Hearth emitters (6..8) stand in for a fire ~0.4m wide; as tight points they blow out the adjacent limestone into bloom
      uStudyLightsPos[i], uStudyLightsCol[i] * s, (i >= 6 && i <= 8) ? 0.42 : (i == 14 || i == 15 || i == 18 || i == 19) ? 0.16 : 0.018,
      outDiff, outSpec
    );
  }
  // Crisp downward 2400K spotlight cone from Spun Antique Brass Dome Banker Lamp (OBJ_04)
  float bVis = doorwayVisibility(worldPos, uBankerPos);
  if (bVis > 0.001) {
    vec3 toFrag = worldPos - uBankerPos;
    float d2 = dot(toFrag, toFrag);
    vec3 dirFromLamp = toFrag * inversesqrt(d2 + 1e-5);
    float coneCos = dot(dirFromLamp, vec3(0.0, -1.0, 0.0));
    float spot = smoothstep(0.32, 0.80, coneCos);
    if (spot > 0.001) {
      evalPointBRDF(
        worldPos, N, V, albedo, roughness, metallic, F0,
        uBankerPos, uBankerCol * spot * 1.45, 0.012,
        outDiff, outSpec
      );
    }
  }
  if (uMuzzleCol.r > 0.001) {
    evalPointBRDF(worldPos, N, V, albedo, roughness, metallic, F0, uMuzzlePos, uMuzzleCol, 0.05, outDiff, outSpec);
  }
  #ifndef MANOR_WICK // whoever wears the candles is lit by each of them, in manorShadeBody
  if (uTaperCol.r > 0.001) {
    // Three stubs on a shoulder: nothing past four metres, and not through a wall.
    float reach = 1.0 - smoothstep(2.4, 4.0, distance(worldPos, uTaperPos));
    if (reach > 0.001) evalPointBRDF(worldPos, N, V, albedo, roughness, metallic, F0, uTaperPos, uTaperCol * reach, 0.035, outDiff, outSpec);
  }
  #endif
  if (uMoonEnabled > 0.001) {
    float m = moonMask(worldPos + N * 0.01) * uMoonEnabled;
    if (uKeySlotLight == ${MOON_KEY} && uMoonBars > 1.5) m *= parlorShad;
    // One metre up the ray stands in for the moon: the same direction everywhere, and no falloff.
    if (m > 0.001) evalPointBRDF(worldPos, N, V, albedo, roughness, metallic, F0, worldPos - uMoonDir, uMoonColor * m * 3.2, 0.0, outDiff, outSpec);
  }
}

// C++20 4-bounce L1-SH probes, one grid per room in a shared atlas, plus the flickering hearth on its own channel.
vec3 sampleRoomGI(int r, vec3 p, vec3 N) {
  vec4 cells = uGiCells[r];
  vec3 c = clamp((p - uGiMin[r]) / (uGiMax[r] - uGiMin[r]), 0.0, 1.0) * (cells.xyz - 1.0) + 0.5; // from the first probe's centre to the last's
  vec3 uvw = vec3(c.xy, c.z + cells.w) / uGiAtlas;
  vec4 shR = texture(uGiShR, uvw), shG = texture(uGiShG, uvw), shB = texture(uGiShB, uvw), shH = texture(uGiHearth, uvw);
  vec3 irrad = max(vec3(0.0), vec3(shR.x + dot(shR.yzw, N), shG.x + dot(shG.yzw, N), shB.x + dot(shB.yzw, N)));
  return (irrad + vec3(1.0, 0.34, 0.055) * (max(0.0, shH.x + dot(shH.yzw, N)) * uHearthFlicker)) * uGiGain[r];
}
vec3 sampleMultiBounceGI(vec3 worldPos, vec3 N) {
  if (uGiEnabled < 0.5) return vec3(0.0);
  // The two nearest rooms. Across the thickness of a wall one hands over to the other, which only a doorway ever shows.
  int r0 = 0, r1 = 0;
  float d0 = 1e6, d1 = 1e6;
  for (int i = 0; i < NUM_GI_ROOMS; i++) {
    vec4 b = uGiPlan[i];
    float d = max(max(b.x - worldPos.x, worldPos.x - b.y), max(b.z - worldPos.z, worldPos.z - b.w));
    if (d < d0) { d1 = d0; r1 = r0; d0 = d; r0 = i; } else if (d < d1) { d1 = d; r1 = i; }
  }
  vec3 p = worldPos + N * 0.14; // off the surface, away from the probes behind it
  vec3 irrad = sampleRoomGI(r0, p, N);
  float w = clamp(0.5 - (d1 - d0) / 0.48, 0.0, 0.5);
  if (w > 0.001) irrad = mix(irrad, sampleRoomGI(r1, p, N), w);
  float breath = 1.0 + 0.012 * sin(uTime * 3.7) + 0.008 * cos(uTime * 8.3);
  return irrad * uGiIntensity * breath;
}

/** The room itself, mirrored: pmremBaker.js. Its cube was drawn from one point, so the ray is followed to the walls first. */
uniform samplerCube uEnvCube;
uniform vec3 uEnvEye, uEnvMin, uEnvMax;
uniform float uEnvMix, uEnvGain;
vec3 boxParallaxCorrect(vec3 P, vec3 R, vec3 eye, vec3 lo, vec3 hi) {
  vec3 r = vec3(abs(R.x) < 1e-5 ? 1e-5 : R.x, abs(R.y) < 1e-5 ? 1e-5 : R.y, abs(R.z) < 1e-5 ? 1e-5 : R.z);
  P = clamp(P, lo + 0.01, hi - 0.01); // a moulding may stand a little way into its wall
  vec3 far = max((hi - P) / r, (lo - P) / r);
  return P + r * max(min(min(far.x, far.y), far.z), 0.0) - eye;
}
vec2 envDFGApprox(float NoV, float rough) {
  vec4 r = rough * vec4(-1.0, -0.0275, -0.572, 0.022) + vec4(1.0, 0.0425, 1.04, -0.04);
  return vec2(-1.04, 1.04) * (min(r.x * r.x, exp2(-9.28 * NoV)) * r.x + r.y) + r.zw;
}
/** What single-scatter GGX loses in the hollows of a rough metal, given back in the metal's own colour. */
vec3 multiScatter(vec3 F0, float NoV, float rough) {
  vec2 dfg = envDFGApprox(NoV, rough);
  return 1.0 + F0 * (1.0 / clamp(dfg.x + dfg.y, 0.08, 1.0) - 1.0);
}
/** broad: the reflection the baked GI gives, already weighted; it stands in outside the room the player is in. */
float roomReflectionWeight(vec3 P) {
  vec3 off = max(uEnvMin - P, P - uEnvMax);
  return uEnvMix * (1.0 - smoothstep(0.12, 0.37, max(off.x, max(off.y, off.z))));
}
vec3 roomReflection(vec3 P, vec3 N, vec3 V, float rough, vec3 F0, vec3 irrad, float ao, vec3 broad) {
  if (uEnvMix < 0.004) return broad;
  float w = roomReflectionWeight(P);
  if (w < 0.004) return broad;
  float NoV = max(dot(N, V), 0.0);
  vec2 dfg = envDFGApprox(NoV, rough);
  vec3 toward = N;
  #ifdef MANOR_BRUSHED
    float turn = 1.0 - brushStretch * (1.0 - rough); // lean the mirror as if it were rolled about the scratches
    toward = normalize(mix(normalize(cross(cross(brushB, V), brushB)), N, turn * turn * turn * turn));
  #endif
  vec3 seen = textureLod(uEnvCube, boxParallaxCorrect(P, reflect(-V, toward), uEnvEye, uEnvMin, uEnvMax), rough * 5.0).rgb;
  // The cube knows the middle of the room, the GI knows this spot: a dark corner must not shine like the middle.
  const vec3 lum = vec3(0.3, 0.6, 0.1);
  float here = dot(irrad, lum) / PI, middle = 0.0;
  vec3 side = N * N; // the six one-texel faces, blended by how much the surface looks at each
  middle += side.x * dot(textureLod(uEnvCube, vec3(sign(N.x), 0.0, 0.0), 7.0).rgb, lum);
  middle += side.y * dot(textureLod(uEnvCube, vec3(0.0, sign(N.y), 0.0), 7.0).rgb, lum);
  middle += side.z * dot(textureLod(uEnvCube, vec3(0.0, 0.0, sign(N.z)), 7.0).rgb, lum);
  float local = clamp((here + 0.004) / (middle + 0.004), 0.12, 1.6);
  float occ = clamp(pow(NoV + ao, exp2(-16.0 * rough - 1.0)) - 1.0 + ao, 0.0, 1.0);
  return mix(broad, seen * (F0 * dfg.x + dfg.y) * multiScatter(F0, NoV, rough) * local * occ * uEnvGain, w);
}

// Evaluate live 1-bounce dynamic VPL bounced off nearest wall/floor from handheld candle
vec3 evalHandheldVPL(vec3 worldPos, vec3 N, vec3 albedo, float metallic) {
  if (uHandEnabled < 0.5) return vec3(0.0);
  vec3 toVpl = uVplPos - worldPos;
  float d2 = dot(toVpl, toVpl);
  float invD = inversesqrt(d2 + 1e-4);
  vec3 L = toVpl * invD;
  float NoL = max(dot(N, L), 0.0);
  float vplCos = max(dot(uVplNormal, -L), 0.08);
  float atten = 1.0 / (d2 + 0.42);
  vec3 irrad = uVplCol * (NoL * vplCos * atten);
  return (1.0 - metallic) * (albedo / PI) * irrad;
}

// Examine view: the object's own material, lit by a fixed three-light studio instead of the room's fire.
// uStudio is 0 everywhere else, so the room renders exactly as before.
uniform float uStudio;
void evalStudioLights(
  vec3 p, vec3 N, vec3 V, vec3 albedo, float rough, float metallic, vec3 F0,
  inout vec3 diff, inout vec3 spec
) {
  evalPointBRDF(p, N, V, albedo, rough, metallic, F0, vec3(-2.6, 3.2, 3.6), vec3(1.00, 0.90, 0.76) * 72.0, 0.05, diff, spec);
  evalPointBRDF(p, N, V, albedo, rough, metallic, F0, vec3(3.8, 0.6, 2.8), vec3(0.62, 0.72, 1.00) * 24.0, 0.05, diff, spec);
  evalPointBRDF(p, N, V, albedo, rough, metallic, F0, vec3(0.8, 2.2, -3.6), vec3(1.00, 0.82, 0.60) * 34.0, 0.05, diff, spec);
}
vec4 studioResolve(vec3 direct, vec3 albedo, float rough, float metallic, vec3 F0, vec3 N, vec3 V, float ao) {
  vec3 R = reflect(-V, N);
  float sky = R.y * 0.5 + 0.5;
  vec3 env = mix(vec3(0.030, 0.026, 0.022), vec3(0.62, 0.54, 0.44), sky * sky);
  vec3 F = F_Schlick(max(dot(N, V), 0.0), F0);
  vec3 kD = (1.0 - F) * (1.0 - metallic);
  vec3 amb = kD * albedo * mix(vec3(0.050, 0.045, 0.040), vec3(0.26, 0.23, 0.20), N.y * 0.5 + 0.5) * ao;
  vec3 refl = F * env * (1.0 - rough * 0.65) * ao * 0.9;
  vec3 c = direct * (0.4 + 0.6 * ao) + amb + refl;
  c = c / (1.0 + c * 0.30);
  return vec4(pow(c, vec3(1.0 / 2.2)), 1.0);
}
`;

// =============================================================================
// 1. GRAND CHAMBER ARCHITECTURAL SURFACE SHADER (Floor + Caustics + Rubble + Frescoes + Vault)
// =============================================================================
// Hidden numerals in the portrait (opts.reveal, see portraitMask.js / portraitClue.js). Only the hand light is
// changed, and only by a torch beam that skims the surface; every other light, the examine view and the
// candle and lantern see the plain canvas. The CPU copy of `rv` lives in portraitClue.js: keep them in step.
const REVEAL_DECL = /* glsl */ `
      uniform sampler2D uRevealMap;
      uniform vec2 uRevealTexel;
      uniform float uRevealChalk;
`;
const REVEAL_BODY = /* glsl */ `
        vec3 hN = N;
        vec3 hAlb = albedo;
        float hRough = rough;
        if (uHandEnabled > 0.5 && uHandSpot > 0.5) {
          vec3 Lr = uHandPos - P;
          float dr = length(Lr);
          Lr /= max(dr, 1e-4);
          float graze = max(dot(Lr, geoN), 0.0);
          float rake = (1.0 - smoothstep(0.36, 0.60, graze)) * smoothstep(0.02, 0.08, graze);
          float beamR = smoothstep(0.885, 0.975, dot(-Lr, uHandDir));
          float rv = rake * beamR * (1.0 - smoothstep(1.7, 2.4, dr));
          if (rv > 0.001) {
            vec2 e = uRevealTexel * 1.6;
            float gx = texture(uRevealMap, vUv + vec2(e.x, 0.0)).g - texture(uRevealMap, vUv - vec2(e.x, 0.0)).g;
            float gy = texture(uRevealMap, vUv + vec2(0.0, e.y)).g - texture(uRevealMap, vUv - vec2(0.0, e.y)).g;
            float glaze = texture(uRevealMap, vUv).r;
            vec2 slope = vec2(gx, gy) * 4.6 * rv;
            hN = perturbNormal(P, N, vMapUv, vec3(0.5 - 0.5 * slope.x, 0.5 - 0.5 * slope.y, 1.0), 1.0);
            // A darker, warmer, glossier glaze where the paint was laid over.
            hAlb = albedo * mix(vec3(1.0), vec3(0.50, 0.37, 0.24), glaze * rv * 0.85);
            hAlb = mix(hAlb, vec3(0.50, 0.46, 0.39), glaze * rv * uRevealChalk); // on a slate it is chalk, not glaze
            hRough = mix(rough, rough * 0.45, glaze * rv);
          }
        }
`;

/** Two maps cost one sampler only if they read the same image the same way. */
function sameTexture(a, b) {
  if (!a || !b) return false;
  if (a === b) return true;
  if (a.matrixAutoUpdate) a.updateMatrix();
  if (b.matrixAutoUpdate) b.updateMatrix();
  return a.source === b.source && a.channel === b.channel && a.wrapS === b.wrapS && a.wrapT === b.wrapT && a.matrix.equals(b.matrix);
}

/**
 * Turns a MeshStandardMaterial / MeshPhysicalMaterial (ours, or one that GLTFLoader made) into a palazzo material, in
 * place. The vertex stage stays three's own, so skinning, morph targets, instancing and MikkTSpace tangents all work;
 * only the lighting is ours: candles, hearth, held light with its shadow and bounce, and the baked GI volume. The
 * scene holds no THREE lights at all.
 *
 * mat.iridescence, clearcoat and sheen are honoured as three has them (thin film over the base, a second glossy layer, Charlie's nap).
 *
 * opts: brushed { amount, axis (object space), lathe } · sssWrap (0..1: light creeps round, and glows through) · isFloor + rubbleAlbedo, rubbleNormalRough, floorCausticAo · reveal (portrait numerals) · isViewmodel · isMetal
 *
 * Samplers: 7 shared (4 GI volumes, shadow cube, shadow atlas, room cube) + albedo, normal, ORM = 10. Clue canvas 11, floor 13.
 * Pointing aoMap, roughnessMap and metalnessMap at one texture is not enough for that: three would still declare and
 * bind three samplers. The chunks below read the packed texture once, so the other two never become active.
 */
const _detailMicroCache = new Map();
const _DETAIL_PRESETS = {
  wax_skin: { uvScale: 14.0, strength: 0.36, roughMod: 0.12, aoMod: 0.16 },
  fabric: { uvScale: 42.0, strength: 0.48, roughMod: 0.12, aoMod: 0.14 },
  metal: { uvScale: 18.0, strength: 0.56, roughMod: 0.20, aoMod: 0.20 },
  leather: { uvScale: 28.0, strength: 0.42, roughMod: 0.15, aoMod: 0.14 },
};
function _tileHash(x, y, s, p) {
  const xx = ((x % p) + p) % p, yy = ((y % p) + p) % p;
  let h = (xx * 374761393 + yy * 668265263 + s * 1442695041) | 0;
  h = ((h ^ (h >> 13)) * 1274126177) | 0;
  return ((h ^ (h >> 16)) >>> 0) / 4294967295;
}
function _tileValueNoise(u, v, p, s) {
  const x = u * p, y = v * p;
  const ix = Math.floor(x), iy = Math.floor(y);
  const fx = x - ix, fy = y - iy;
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const a = _tileHash(ix, iy, s, p), b = _tileHash(ix + 1, iy, s, p);
  const c = _tileHash(ix, iy + 1, s, p), d = _tileHash(ix + 1, iy + 1, s, p);
  return (a + (b - a) * sx) * (1 - sy) + (c + (d - c) * sx) * sy;
}
function getDetailMicroTexture(spec) {
  const kind = typeof spec === 'string' ? spec : (spec?.kind || 'fabric');
  const preset = _DETAIL_PRESETS[kind] ?? _DETAIL_PRESETS.fabric;
  const cfg = typeof spec === 'object' ? { ...preset, ...spec, kind } : { ...preset, kind };
  if (_detailMicroCache.has(kind)) return { ...cfg, map: _detailMicroCache.get(kind) };
  const S = 256;
  const h = new Float32Array(S * S);
  for (let y = 0; y < S; y++) {
    const v = y / S;
    for (let x = 0; x < S; x++) {
      const u = x / S;
      let val = 0.5;
      if (kind === 'fabric') {
        const warp = Math.sin(u * Math.PI * 64) * 0.5 + 0.5;
        const weft = Math.sin(v * Math.PI * 64) * 0.5 + 0.5;
        const twill = Math.sin((u + v) * Math.PI * 32) * 0.5 + 0.5;
        val = 0.35 * warp * (1 - 0.5 * weft) + 0.35 * weft * (1 - 0.5 * warp) + 0.22 * twill + 0.16 * _tileValueNoise(u, v, 32, 17);
      } else if (kind === 'metal') {
        const n1 = _tileValueNoise(u, v, 8, 3);
        const n2 = _tileValueNoise(u, v, 16, 11);
        const n3 = _tileValueNoise(u, v, 48, 29);
        const pit = Math.pow(n2, 2.2) * 0.55;
        val = 0.55 * n1 - pit + 0.30 * n3 + 0.35;
      } else if (kind === 'leather') {
        const n1 = _tileValueNoise(u, v, 20, 7);
        const n2 = _tileValueNoise(u, v, 40, 19);
        const pebble = Math.sin(n1 * Math.PI * 2) * 0.22 + (1 - Math.abs(n2 * 2 - 1)) * 0.45;
        val = 0.30 + pebble * 0.65 + 0.14 * _tileValueNoise(u, v, 64, 41);
      } else {
        // wax_skin: fine organic pores + gentle cooled wax micro-crackle
        const n1 = _tileValueNoise(u, v, 12, 5);
        const n2 = _tileValueNoise(u, v, 32, 23);
        const crack = Math.abs(_tileValueNoise(u, v, 16, 37) - 0.5);
        const pore = Math.pow(_tileValueNoise(u, v, 64, 53), 2.5) * 0.32;
        val = 0.45 * n1 + 0.25 * n2 - pore + Math.min(0.2, crack * 0.5) + 0.12;
      }
      h[y * S + x] = val;
    }
  }
  const data = new Uint8Array(S * S * 4);
  const bump = kind === 'fabric' ? 2.4 : kind === 'metal' ? 2.8 : kind === 'leather' ? 2.2 : 1.9;
  for (let y = 0; y < S; y++) {
    const ym = (y + S - 1) % S, yp = (y + 1) % S;
    for (let x = 0; x < S; x++) {
      const xm = (x + S - 1) % S, xp = (x + 1) % S;
      const dx = (h[y * S + xp] - h[y * S + xm]) * bump;
      const dy = (h[yp * S + x] - h[ym * S + x]) * bump;
      const o = (y * S + x) * 4;
      data[o] = Math.max(0, Math.min(255, Math.round(128 - dx * 127)));
      data[o + 1] = Math.max(0, Math.min(255, Math.round(128 - dy * 127)));
      data[o + 2] = Math.max(0, Math.min(255, Math.round(Math.max(0, Math.min(1, h[y * S + x])) * 255)));
      data[o + 3] = Math.max(140, Math.min(255, Math.round(145 + Math.max(0, Math.min(1, h[y * S + x])) * 110)));
    }
  }
  const tex = new THREE.DataTexture(data, S, S, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 4;
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  _detailMicroCache.set(kind, tex);
  return { ...cfg, map: tex };
}

export function patchManorPhysicalMaterial(mat, sharedUniforms, opts = {}) {
  const isFloor = !!opts.isFloor;
  const reveal = opts.reveal || null;
  const isViewmodel = !!opts.isViewmodel;
  const isMetal = opts.isMetal ?? mat.metalness >= 0.5;
  const brushed = opts.brushed || null, sss = opts.sssWrap || 0;
  const ormolu = opts.ormolu || null; // 'gold' | 'iron' | null
  const beeswax = !!opts.beeswax;
  const wick = opts.wick || null; // { value: 0..1 }: the wearer's own candles, see wearCandles()
  const detail = opts.detail ? getDetailMicroTexture(opts.detail) : null;

  const extra = {};
  if (brushed) mat.defines = { ...mat.defines, MANOR_BRUSHED: '' };
  if (sss > 0 && !isMetal) mat.defines = { ...mat.defines, MANOR_SSS: Math.min(1, sss).toFixed(3) };
  if (isViewmodel) mat.defines = { ...mat.defines, MANOR_VM: '' };
  if (wick) {
    mat.defines = { ...mat.defines, MANOR_WICK: '' };
    extra.uWickGlow = wick;
  }
  if (detail) {
    extra.uDetailMap = { value: detail.map };
    extra.uDetailParams = { value: new THREE.Vector4(detail.uvScale, detail.strength, detail.roughMod, detail.aoMod) };
  }
  if (isFloor) {
    extra.uRubbleAlbedo = { value: opts.rubbleAlbedo };
    extra.uRubbleNormalRough = { value: opts.rubbleNormalRough };
    extra.uFloorCausticAo = { value: opts.floorCausticAo };
  }
  if (reveal) {
    extra.uRevealMap = { value: reveal };
    extra.uRevealChalk = { value: opts.revealChalk ?? 0 };
    extra.uRevealTexel = { value: new THREE.Vector2(1 / reveal.image.width, 1 / reveal.image.height) };
  }
  if (isFloor || reveal) mat.defines = { ...mat.defines, USE_UV: '' }; // both read the untransformed uv

  // Read when the program is built, so maps assigned after patching (or by GLTFLoader) are seen.
  const variant = () => {
    const roughMetal = sameTexture(mat.roughnessMap, mat.metalnessMap);
    return {
      roughMetal,
      orm: roughMetal && sameTexture(mat.roughnessMap, mat.aoMap),
      // Our own albedo JPGs/WebPs are uploaded raw and decoded with a 2.2 power. sRGB KTX2 maps are decoded by hardware.
      rawAlbedo: !!mat.map && mat.map.colorSpace === THREE.NoColorSpace,
    };
  };
  const flags = () => {
    const v = variant();
    return [
      isFloor && 'floor', reveal && 'reveal', ormolu && (ormolu === 'iron' ? 'ormoluIron' : 'ormolu'), beeswax && 'beeswax', wick && 'wick',
      detail && `det_${detail.kind}`,
      mat.clearcoat > 0 && 'coat', mat.sheen > 0 && 'sheen',
      isViewmodel && 'vm', isMetal && 'metal', mat.iridescence > 0 && 'film', brushed && `brushed${[brushed.amount, !!brushed.lathe, ...brushed.axis].join(',')}`, sss && `wax${sss}`, v.orm ? 'orm' : v.roughMetal && 'rm', v.rawAlbedo && 'raw',
    ].filter(Boolean).join('+') || 'std';
  };
  mat.customProgramCacheKey = () => `manor-phys-v2:${flags()}`;

  mat.onBeforeCompile = (shader) => {
    const v = variant();
    Object.assign(shader.uniforms, sharedUniforms, extra);

    const beeswaxVertDecl = beeswax ? /* glsl */ `
attribute float aLocalY;
#ifdef USE_INSTANCING
attribute float aInstancePhase;
attribute float aInstanceHeight;
#endif
varying float vBeeswaxLocalY;
varying float vBeeswaxPhase;
varying float vBeeswaxHeight;` : '';
    const beeswaxVertBody = beeswax ? /* glsl */ `
        vBeeswaxLocalY = aLocalY;
        #ifdef USE_INSTANCING
          vBeeswaxPhase = aInstancePhase;
          vBeeswaxHeight = aInstanceHeight;
        #else
          vBeeswaxPhase = 1.7;
          vBeeswaxHeight = 0.135;
        #endif` : '';

    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vManorPos;${brushed ? '\nvarying vec3 vManorAxis;' : ''}${beeswaxVertDecl}${wick ? '\nattribute vec4 aWick;\nattribute float aWickAll;\nvarying vec4 vWick;\nvarying float vWickAll;' : ''}`)
      .replace('#include <project_vertex>', /* glsl */ `#include <project_vertex>
        vec4 manorPos = vec4(transformed, 1.0);
        #ifdef USE_BATCHING
          manorPos = batchingMatrix * manorPos;
        #endif
        #ifdef USE_INSTANCING
          manorPos = instanceMatrix * manorPos;
        #endif
        vManorPos = (modelMatrix * manorPos).xyz;${brushed ? `\nvManorAxis = mat3(modelMatrix) * vec3(${brushed.axis.map((x) => x.toFixed(3)).join(', ')});` : ''}${beeswaxVertBody}${wick ? /* glsl */ `
        vWick = aWick;
        vWickAll = aWickAll;
        #ifdef USE_SKINNING
          vWick.xyz = mat3(skinMatrix) * vWick.xyz;
        #endif
        vWick.xyz = mat3(modelMatrix) * vWick.xyz;` : ''}`);

    const chunk = (name, code) => {
      const tag = `#include <${name}>`;
      if (!shader.fragmentShader.includes(tag)) throw new Error(`patchManorPhysicalMaterial: three no longer has ${tag}`);
      shader.fragmentShader = shader.fragmentShader.replace(tag, () => code);
    };
    chunk('lights_pars_begin', `#include <lights_pars_begin>
      varying vec3 vManorPos;
      ${brushed ? 'varying vec3 vManorAxis;' : ''}
      ${beeswax ? 'varying float vBeeswaxLocalY;\nvarying float vBeeswaxPhase;\nvarying float vBeeswaxHeight;' : ''}
      ${detail ? 'uniform sampler2D uDetailMap;\nuniform vec4 uDetailParams;' : ''}
      ${wick ? 'varying vec4 vWick;\nvarying float vWickAll;\nuniform float uWickGlow;' : ''}
      ${COMMON_LIGHTING_GLSL}
      ${MANOR_ROOM_LIGHT_GLSL}
      ${isFloor ? FLOOR_DECL : ''}
      ${reveal ? REVEAL_DECL : ''}`);
    if (v.rawAlbedo) chunk('map_fragment', 'diffuseColor.rgb *= pow(texture2D(map, vMapUv).rgb, vec3(2.2));');
    if (v.roughMetal) {
      chunk('roughnessmap_fragment', 'vec4 manorOrm = texture2D(roughnessMap, vRoughnessMapUv);\nfloat roughnessFactor = roughness * manorOrm.g;');
      chunk('metalnessmap_fragment', 'float metalnessFactor = metalness * manorOrm.b;');
    }
    if (isFloor) chunk('normal_fragment_maps', FLOOR_NORMAL_BODY);
    else if (detail) chunk('normal_fragment_maps', /* glsl */ `
      float manorDetFade = smoothstep(6.5, 1.2, length(vViewPosition)) * smoothstep(0.14, 0.24, roughnessFactor); // no pores on a wet eye
      #ifdef USE_NORMALMAP_TANGENTSPACE
        vec4 manorDetS = texture2D(uDetailMap, vNormalMapUv * uDetailParams.x);
        vec3 mapN = texture2D(normalMap, vNormalMapUv).xyz * 2.0 - 1.0;
        mapN.xy *= normalScale;
        mapN.xy += (manorDetS.xy * 2.0 - 1.0) * (uDetailParams.y * manorDetFade);
        normal = normalize(tbn * mapN);
      #else
        vec4 manorDetS = vec4(0.5, 0.5, 0.5, 1.0);
      #endif
    `);
    // Only the frame that three's clearcoat code reads afterwards; the loops over THREE lights are gone.
    chunk('lights_fragment_begin', /* glsl */ `
      vec3 geometryPosition = -vViewPosition;
      vec3 geometryNormal = normal;
      vec3 geometryViewDir = normalize(vViewPosition);
      vec3 geometryClearcoatNormal = vec3(0.0);
      #ifdef USE_CLEARCOAT
        geometryClearcoatNormal = clearcoatNormal;
      #endif`);
    chunk('lights_fragment_maps', '');
    chunk('lights_fragment_end', manorShadeBody({ isFloor, reveal: !!reveal, isViewmodel, isMetal, orm: v.orm, brushed, sss, ormolu, beeswax, detail: !!detail, wick }));
    chunk('aomap_fragment', ''); // the occlusion is already in manorColor
    chunk('opaque_fragment', 'outgoingLight = manorColor;\n#include <opaque_fragment>');
  };

  Object.defineProperties(mat, {
    // Same shape a ShaderMaterial has, for code that builds a sibling material from an existing one (bustClue.js).
    // Not enumerable and not in userData: Material.copy() would try to turn the GI volumes into JSON.
    uniforms: { value: sharedUniforms, configurable: true },
    isManorPhysical: { value: true, configurable: true },
    manorFlags: { get: flags, configurable: true },
    manorOpts: { value: opts, configurable: true },
  });
  mat.needsUpdate = true;
  return mat;
}

/**
 * Lights a body by the candles it wears. `wicks`: [bone, x, y, z] in bone space; `glow()`: 0..1, read every frame.
 * The mesh gets its own copies of its materials (same shader programs), because every wearer burns and goes out alone.
 */
export function wearCandles(mesh, wicks, glow, sharedUniforms) {
  const geo = mesh.geometry;
  if (!geo.attributes.aWick) { // shared by all who wear this mesh
    const { bones, boneInverses } = mesh.skeleton, pos = geo.attributes.position, out = new Float32Array(pos.count * 4), all = new Float32Array(pos.count);
    const at = wicks.map(([name, x, y, z]) => {
      const toBone = boneInverses[bones.findIndex((b) => b.name === name)].clone().multiply(mesh.bindMatrix);
      return { p: new THREE.Vector3(x, y, z).applyMatrix4(toBone.clone().invert()), metres: toBone.getMaxScaleOnAxis() };
    });
    const v = new THREE.Vector3(), d = new THREE.Vector3(), sum = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i);
      sum.set(0, 0, 0);
      let near = 1;
      for (const { p, metres } of at) {
        const dist = d.subVectors(p, v).length() * metres;
        near = Math.min(near, dist);
        const fall = WICK_FLUX / (dist * dist + 0.006);
        all[i] += fall;
        sum.addScaledVector(d, fall / Math.max(dist, 1e-3)); // still in mesh units: skinning scales it to metres
      }
      sum.toArray(out, i * 4);
      out[i * 4 + 3] = near;
    }
    geo.setAttribute('aWick', new THREE.BufferAttribute(out, 4));
    geo.setAttribute('aWickAll', new THREE.BufferAttribute(all, 1));
  }
  const wick = { get value() { return glow(); } };
  const own = (m) => patchManorPhysicalMaterial(m.clone(), sharedUniforms, { ...m.manorOpts, wick });
  const mats = [mesh.material].flat().map(own);
  mesh.material = Array.isArray(mesh.material) ? mats : mats[0];
  return () => mats.forEach((m) => m.dispose());
}
const WICK_FLUX = 0.09;

/** Everything direct except the held light: chandelier (shadowed), study, parlor, banker lamp, muzzle flash. */
const MANOR_ROOM_LIGHT_GLSL = /* glsl */ `
float manorChandelierShadow(vec3 P, vec3 N) {
  if (P.x >= 4.6) return 1.0;
  return mix(0.36, 1.0, sampleCubeShadowPCF(0.0, P, N, uChandelierShadowPos, 15.0, 0.048, 0.036));
}
void manorRoomDirect(
  vec3 P, vec3 N, vec3 V, vec3 albedo, float rough, float metal, vec3 F0, float softR2, float chShadow,
  inout vec3 diff, inout vec3 spec
) {
  vec3 d = vec3(0.0), s = vec3(0.0);
  int here = regionOf(P);
  if (uCandlesNear > 0.5 && (here == 0 || (here == 1 && uPortalOpen[0] > 0.004) || (here == 2 && uPortalOpen[1] > 0.004) || (here == 5 && uPortalOpen[6] > 0.004))) for (int i = 0; i < NUM_CANDLES; i++) {
    evalPointBRDF(P, N, V, albedo, rough, metal, F0, uCandlePos[i], uCandleCol[i], softR2, d, s);
  }
  diff += d * chShadow;
  spec += s * chShadow;
  evalStudyParlorLights(P, N, V, albedo, rough, metal, F0, diff, spec);
}
`;

const FLOOR_DECL = /* glsl */ `
uniform sampler2D uRubbleAlbedo;
uniform sampler2D uRubbleNormalRough; // RG = tangent normal xy, B = roughness
uniform sampler2D uFloorCausticAo;
`;

// Baked floor data, and exposed honed diamond tiles blending into dusty stucco rubble at the hall's edges.
const FLOOR_NORMAL_BODY = /* glsl */ `
  vec4 fData = texture2D(uFloorCausticAo, vUv);
  float caustic = fData.r;
  float rubbleMask = fData.a;
  vec2 rubUv = vUv * vec2(4.2, 6.3);
  vec3 rubAlb = pow(texture2D(uRubbleAlbedo, rubUv).rgb, vec3(2.2)) * 0.42;
  vec3 rubNR = texture2D(uRubbleNormalRough, rubUv).rgb;
  vec2 rubXy = rubNR.xy * 2.0 - 1.0;
  vec3 rubNrm = vec3(rubNR.xy, sqrt(max(0.0, 1.0 - dot(rubXy, rubXy))) * 0.5 + 0.5);

  // Keep grout seams rough (>0.55) while honing smooth stone tile centers (0.09..0.22)
  // so all 32 flames create blazing vertical specular streaks across the dark foreground tiles (IMG_2034.JPG!)
  float tileRough = clamp(roughnessFactor, 0.07, 0.98);
  float isTileFace = 1.0 - smoothstep(0.38, 0.58, tileRough);
  float honedRough = mix(tileRough, clamp(tileRough * 0.52, 0.085, 0.22), isTileFace);
  diffuseColor.rgb = mix(diffuseColor.rgb, rubAlb, rubbleMask);
  roughnessFactor = mix(honedRough, clamp(rubNR.b, 0.78, 0.98), rubbleMask);
  float floorSpecBoost = mix(2.65, 0.45, rubbleMask) * mix(0.35, 1.0, isTileFace);

  // The blend normalises the still-encoded (0..1) texels, which leans every tile's normal the same way. The hall's
  // reflection streaks were tuned on that lean, so it stays.
  vec3 mapN = normalize(mix(texture2D(normalMap, vNormalMapUv).xyz, rubNrm, rubbleMask)) * 2.0 - 1.0;
  mapN.xy *= normalScale;
  normal = normalize(tbn * mapN);
`;

function manorShadeBody({ isFloor, reveal, isViewmodel, isMetal, orm, brushed, sss, ormolu, beeswax, detail = false, wick = null }) {
  return /* glsl */ `
      vec3 manorColor;
      {
        vec3 P = vManorPos;
        vec3 N = inverseTransformDirection(normal, viewMatrix);
        vec3 geoN = inverseTransformDirection(nonPerturbedNormal, viewMatrix);
        vec3 V = normalize(uCameraPos - P);
        vec3 albedo = diffuseColor.rgb;
        float rough = clamp(roughnessFactor, ${beeswax ? '0.36, 0.80' : '0.07, 0.98'});
        float metal = metalnessFactor;
        float ao = 1.0;
        #ifdef USE_AOMAP
          ao = (${orm ? 'manorOrm.r' : 'texture2D(aoMap, vAoMapUv).r'} - 1.0) * aoMapIntensity + 1.0;
        #endif
        ${detail ? `
        rough = clamp(rough + (manorDetS.z - 0.5) * uDetailParams.z * manorDetFade, 0.07, 0.98);
        ao *= mix(1.0, manorDetS.w, uDetailParams.w * manorDetFade);` : ''}
        ${isFloor ? 'ao *= fData.g;' : ''}
        float NoV = max(dot(N, V), 1e-4);
        ${ormolu || beeswax ? `float reliefH = ${orm ? 'manorOrm.a' : '0.5'};` : ''}
        ${ormolu ? /* glsl */ `
        // Separate raised sculpted gold rims/scrollwork (high h) from deep oxidized dark-bronze patina (low h).
        float raisedMask = smoothstep(0.38, 0.78, reliefH);
        const vec3 burnishedGold = vec3(0.88, 0.56, 0.14);
        const vec3 oxidizedBronze = vec3(0.035, 0.020, 0.008);
        ${ormolu === 'iron' ? `
        albedo = vec3(0.045, 0.038, 0.032) * (0.6 + 0.5 * albedo);
        metal = 0.84;
        rough = 0.50;
        ` : `
        albedo = mix(oxidizedBronze, burnishedGold, raisedMask) * (0.45 + 0.65 * albedo);
        metal = mix(0.75, 0.96, raisedMask);
        rough = mix(0.58, 0.14, raisedMask);
        `}` : ''}
        ${beeswax ? /* glsl */ `
        // Aged creamy honey-ivory beeswax and Beer-Lambert SSS from the candle's own flame above the melt crater.
        albedo *= mix(vec3(0.76, 0.65, 0.48), vec3(1.00, 0.92, 0.78), smoothstep(0.0, 0.80, vBeeswaxLocalY));
        float distBelowRim = max(0.0, 1.0 - vBeeswaxLocalY) * max(vBeeswaxHeight, 0.045);
        float waxFlicker = 1.0 + 0.09 * sin(uTime * 7.8 + vBeeswaxPhase) + 0.05 * sin(uTime * 18.4 + vBeeswaxPhase * 2.1);
        vec3 sssTrans = vec3(
          exp(-distBelowRim * 36.0),
          exp(-distBelowRim * 58.0),
          exp(-distBelowRim * 115.0)
        );
        float thinRimBoost = 0.72 + 0.45 * (1.0 - NoV) + 0.30 * (1.0 - reliefH);
        vec3 ownFlameSSS = sssTrans * vec3(3.4, 1.85, 0.46) * thinRimBoost * waxFlicker;` : ''}
        vec3 F0 = ${beeswax ? 'vec3(0.032)' : `mix(vec3(${isFloor ? '0.058' : '0.040'}), albedo, metal)`};
        #ifdef USE_IRIDESCENCE
          // A film a few hundred nanometres thick: heat-blued steel, tarnish on gilding. Thinner where it is worn smooth.
          float film = mix(iridescenceThicknessMinimum, iridescenceThicknessMaximum, smoothstep(0.08, 0.6, rough));
          F0 = mix(F0, clamp(evalIridescence(1.0, iridescenceIOR, NoV, film, F0), 0.0, 1.0), iridescence * metal);
        #endif
        ${brushed ? `
          vec3 brushAxis = normalize(vManorAxis);
          brushT = ${brushed.lathe ? 'brushAxis - N * dot(brushAxis, N)' : 'cross(brushAxis, N)'};
          brushStretch = ${brushed.amount.toFixed(3)} * smoothstep(0.02, 0.2, length(brushT)); // none on a flat end, which has no direction
          brushT = normalize(brushT + vec3(1e-5, 2e-5, 3e-5)); brushB = normalize(cross(N, brushT)); brushT = cross(brushB, N);` : ''}
        const float specGain = ${isMetal ? '1.15' : '1.0'};

        if (uStudio > 0.5) {
          vec3 sd = vec3(0.0), ss = vec3(0.0);
          evalStudioLights(P, N, V, albedo, rough, metal, F0, sd, ss);
          manorColor = studioResolve(sd + ss * specGain + totalEmissiveRadiance${beeswax ? ' + ownFlameSSS * 0.6' : ''}, albedo, rough, metal, F0, N, V, ao).rgb;
        } else {
          // 1. Room firelight and its reflections
          float chShadow = manorChandelierShadow(P, N);
          vec3 directDiff = vec3(0.0), directSpec = vec3(0.0);
          manorRoomDirect(P, N, V, albedo, rough, metal, F0, ${isMetal ? '0.022' : beeswax ? '0.024' : '0.028'}, chShadow, directDiff, directSpec);
          ${isMetal ? 'vec3 ms = multiScatter(F0, NoV, rough); directSpec *= ms;' : ''}
          vec3 directTotal = (directDiff + directSpec * specGain${isFloor ? ' * floorSpecBoost' : ''}) * ${isMetal ? '(0.28 + 0.72 * ao)' : beeswax ? '(0.45 + 0.55 * ao)' : '(0.35 + 0.65 * ao)'};

          ${wick ? /* glsl */ `
          // His own candles, worked out per vertex at rest and turned with the bones: the summed direction, and the total whatever
          // its direction, so that a face between two flames is not left dark because they cancel out.
          float wickE = length(vWick.xyz);
          if (uWickGlow > 0.001 && wickE > 1e-4) {
            vec3 wickL = vWick.xyz / wickE, wickH = normalize(wickL + V);
            float wickRaw = dot(N, wickL), wickNoL = max(wickRaw, 0.0);
            vec3 wickRad = vec3(1.0, 0.50, 0.17) * wickE * uWickGlow;
            vec3 wickWrap = vec3(0.26, 0.09, 0.045) * ${(sss || 0).toFixed(2)};
            directTotal += (1.0 - metal) * albedo / PI * wickRad * clamp((vec3(wickRaw) + wickWrap) / (1.0 + wickWrap), 0.0, 1.0) * ao;
            directTotal += mix(albedo, F0 * 1.6, metal) / PI * vec3(1.0, 0.50, 0.17) * uWickGlow * 0.085 * vWickAll * (0.75 + 0.25 * wickRaw) * ao * ao;
            float wickA = max(rough < 0.2 ? 0.03 : 0.09, rough * rough); // several flames, not a point; an eye keeps its glint
            directTotal += manorD_GGX(max(dot(N, wickH), 0.0), wickA) * V_SmithGGX(NoV, wickNoL, wickA) * F_Schlick(max(dot(V, wickH), 0.0), F0) * wickRad * wickNoL * ao;
            ${sss ? `
            // The wax under each flame lets its light through, by nearly the law of the room candles: red travels farthest.
            directTotal += sqrt(albedo) * exp(-vWick.w * vec3(46.0, 64.0, 115.0)) * vec3(3.4, 1.85, 0.46) * 0.6 * uWickGlow * (0.72 + 0.45 * (1.0 - NoV));` : ''}
          }` : ''}
          ${isFloor ? /* glsl */ `
          // Projected shimmering crystal caustics on the diamond stone floor
          if (caustic > 0.001) {
            float shimmer = 0.78 + 0.22 * sin(uTime * 6.4 + P.x * 14.0 + P.z * 11.0);
            float shimmer2 = 0.85 + 0.15 * cos(uTime * 11.2 - P.x * 21.0 + P.z * 17.0);
            directTotal += albedo * vec3(1.0, 0.52, 0.16) * caustic * shimmer * shimmer2 * (1.0 - rubbleMask * 0.85) * 0.42;
          }` : ''}

          // 2. Baked 4-bounce GI (toggle: G), diffuse plus a broad warm reflection
          vec3 giIrrad = sampleMultiBounceGI(P, N);
          vec3 giRefl = roomReflectionWeight(P) > 0.999 ? vec3(0.0) : sampleMultiBounceGI(P, reflect(-V, N)); // the reflection cube covers it
          vec3 giF = F_Schlick(NoV, F0);
          vec3 giDiffuse = (1.0 - giF) * (1.0 - metal) * albedo / PI * giIrrad * ao;
          float giGloss = (1.0 - rough) * (1.0 - rough) * 0.28;
          ${isMetal ? 'giGloss = mix(giGloss, (1.0 - rough * 0.72) * 0.55, metal);' : ''}
          vec3 giTotal = giDiffuse + roomReflection(P, N, V, rough, F0, giIrrad, ao, giF * giRefl * giGloss * ao);
          ${ormolu ? /* glsl */ `
          // Fire-reactive sculpted rim sheen: grazing edges catch molten copper-gold reflections from nearby flames.
          float localFire = clamp(length(directSpec + directDiff) * 0.65 + length(giIrrad) * 0.25, 0.04, 1.6);
          directTotal += burnishedGold * vec3(1.0, 0.44, 0.09) * pow(1.0 - NoV, 3.6) * (0.35 + 0.95 * raisedMask) * ${ormolu === 'iron' ? '0.2' : '1.0'} * localFire * 0.36;` : isMetal ? /* glsl */ `
          // Grazing edges of worked metal pick up the nearest fire
          float localFire = clamp(length(directSpec + directDiff) * 0.65 + length(giIrrad) * 0.25, 0.04, 1.6);
          directTotal += albedo * vec3(1.0, 0.62, 0.30) * pow(1.0 - NoV, 3.6) * metal * localFire * 0.36;` : ''}

          // 3. Held light: direct, shadowed, plus its live one-bounce VPL
          vec3 handDiff = vec3(0.0), handSpec = vec3(0.0);
          float handShad = 1.0;
          ${reveal ? REVEAL_BODY : ''}
          if (uHandEnabled > 0.5) {
            ${isViewmodel ? 'handShad = 0.22; // a hand\'s breadth from the flame, so eased as an iris would\n            // The hand holds the light: it is never in the shadow map, and must not be shadowed by the room in front of it.' : /* glsl */ `
            float hSpotPcf = sampleSpotShadowPCF(uHandShadowMat, vec2(0.5, 1.0), P, N, uHandPos, 12.0, 0.0038, 0.022);
            handShad = mix(0.05, 1.0, hSpotPcf);`}
            evalPointBRDF(
              P, ${reveal ? 'hN' : 'N'}, V, ${reveal ? 'hAlb' : 'albedo'}, ${reveal ? 'hRough' : 'rough'}, metal, F0,
              uHandPos, uHandCol * handShad * handCone(P), ${ormolu ? '0.014' : beeswax ? '0.015' : '0.020'}, handDiff, handSpec
            );
            ${sss ? `
            // Wax: light creeps past the edge of the shadow, and through whatever stands between it and the eye.
            vec3 wl = uHandPos - P; float w2 = dot(wl, wl); wl *= inversesqrt(w2 + 1e-5);
            vec3 fall = uHandCol * handCone(P) * doorwayVisibility(P, uHandPos) / (w2 + ${isViewmodel ? '0.020' : '0.080'})${isViewmodel ? '' : ' * mix(0.15, 1.0, handShad)'}; // not through a door
            handDiff += albedo / PI * fall * ${sss.toFixed(2)} * (max(0.0, (dot(N, wl) + 0.55) / 1.55) - max(dot(N, wl), 0.0)) * vec3(1.0, 0.55, 0.25);
            handDiff += fall * ${sss.toFixed(2)} * 0.05 * pow(clamp(dot(V, -wl), 0.0, 1.0), 3.0) * vec3(1.0, 0.42, 0.08) * sqrt(albedo) * 1.15;` : ''}
          }
          ${isMetal ? 'handSpec *= ms;' : ''}
          vec3 handTotal = handDiff + handSpec + evalHandheldVPL(P, N, albedo, metal) * ao;
          ${wick ? '// The lantern is set for walls metres away. On him it would bleach the coat white, so he gets less of it and its brightest part is rolled off.\n          handTotal *= mix(1.0, 0.1, uHandSpot) / (1.0 + 0.8 * dot(handTotal, vec3(0.2126, 0.7152, 0.0722)));' : ''}

          ${isViewmodel ? /* glsl */ `
          // A hand is centimetres from the flame. The light is eased before it meets the cloth, so wool stays darker than
          // linen however near it is, and the edge between lit and unlit is soft. The far side gets what the room gives back.
          vec3 vmL = normalize(uHandPos - P);
          vec3 vmE = 0.35 * handDiff / max(albedo, vec3(0.004));
          vmE /= 1.0 + 0.45 * dot(vmE, vec3(0.2126, 0.7152, 0.0722));
          float vmWrap = 0.5 + 0.5 * dot(N, vmL);
          vmE += uHandCol * handCone(P) * 0.18 * vmWrap * vmWrap;
          vec3 vmS = 0.35 * handSpec * mix(1.0, 0.1, smoothstep(0.40, 0.80, rough) * (1.0 - metal)); // cloth has no glints, steel does vmS /= 1.0 + mix(5.0, 1.2, metal) * dot(vmS, vec3(0.2126, 0.7152, 0.0722));
          handTotal = albedo * vmE + vmS + evalHandheldVPL(P, N, albedo, metal) * ao;
          handTotal /= 1.0 + 0.9 * dot(handTotal, vec3(0.2126, 0.7152, 0.0722));` : ''}

          ${isViewmodel ? 'directTotal /= 1.0 + 0.8 * dot(directTotal, vec3(0.2126, 0.7152, 0.0722)); // a polished plate mirrors the hearth, and a muzzle flash is a hand away' : ''}
          manorColor = directTotal + giTotal + handTotal${beeswax ? ' + ownFlameSSS * (0.65 + 0.35 * ao)' : ''};

          #ifdef USE_SHEEN
            // Soft grazing nap of velvet, damask and wool
            manorColor += mix(albedo, vec3(1.0, 0.78, 0.52), 0.35) * min(IBLSheenBRDF(N, V, clamp(material.sheenRoughness, 0.2, 1.0)) * 5.0, 1.0) * material.sheenColor
              * (length(directDiff) * 0.85 + length(giIrrad) * 0.35);
          #endif

          #ifdef USE_CLEARCOAT
            // Varnish or polish: a second, smooth dielectric layer over the base.
            // Reuses directSpec/handShad/giRefl to avoid a second 59-light loop, shadow PCF, and 3D GI fetch per pixel.
            vec3 cN = inverseTransformDirection(clearcoatNormal, viewMatrix);
            float cR = max(material.clearcoatRoughness, 0.07);
            float cNoV = max(dot(cN, V), 0.0);
            vec3 cD = vec3(0.0), cS = vec3(0.0);
            if (uHandEnabled > 0.5) {
              evalPointBRDF(P, cN, V, vec3(0.0), cR, 0.0, vec3(0.04), uHandPos, uHandCol * handShad * handCone(P), 0.020, cD, cS);${isViewmodel ? '\n              cS *= 0.35; cS /= 1.0 + 3.0 * dot(cS, vec3(0.2126, 0.7152, 0.0722)); // centimetres from the lamp, as above' : ''}
            }
            float cBaseScale = mix(1.0, 0.04 / max(dot(F0, vec3(0.3333)), 0.04), metal);
            cS += directSpec * cBaseScale * clamp(rough / cR, 0.5, 1.8) * 0.55;
            vec3 cF0 = F_Schlick(cNoV, vec3(0.04));
            vec3 cF = cF0 * material.clearcoat;
            cS += roomReflection(P, cN, V, cR, vec3(0.04), giIrrad, ao, cF0 * giRefl * (1.0 - cR) * 0.4 * ao);
            manorColor = manorColor * (1.0 - cF) + cS * material.clearcoat;
          #endif

          manorColor += totalEmissiveRadiance;

          // Render-Pass Inspector (V key)
          if (uDebugPass == 1) manorColor = directTotal${beeswax ? ' + ownFlameSSS' : ''};
          else if (uDebugPass == 2) manorColor = giTotal * 2.2;
          else if (uDebugPass == 3) manorColor = handTotal * 1.8;
          else if (uDebugPass == 4) manorColor = albedo * 1.4;
          else if (uDebugPass == 5) manorColor = N * 0.5 + 0.5;
          else if (uDebugPass == 6) manorColor = ${beeswax ? 'vec3(rough, sssTrans.r, ao)' : `vec3(rough, ao, ${isMetal ? 'metal' : '0.0'})`};
          else if (uDebugPass == 7) manorColor = ${isFloor ? 'vec3(caustic * 0.6, rubbleMask, ao * 0.4)' : ormolu ? 'vec3(raisedMask, pow(1.0 - NoV, 3.6), 0.0)' : 'vec3(0.0, 0.0, ao * 0.4)'};
          else if (uDebugPass == 10) manorColor = vec3(${isViewmodel ? 'handShad' : 'evalDebugKeyShadow(P, N, chShadow, handShad)'});
        }
      }
  `;
}

// ---- bullet damage ----
/**
 * One hole in something, drawn over it (decals.js holds the pool and the atlas). The parallax goes four steps and one secant into the
 * height map; the held light is followed three steps back out, so a hole fills with shadow when the light rakes across it.
 * Samplers: 4 GI volumes, shadow cube, shadow atlas, room cube, impact atlas = 8.
 */
export function createBallisticDecalMaterial(sharedUniforms, impactAtlas) {
  return new THREE.ShaderMaterial({
    name: 'ballisticDecal',
    glslVersion: THREE.GLSL3, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    uniforms: { ...sharedUniforms, uImpactAtlas: { value: impactAtlas } },
    vertexShader: /* glsl */ `
      in vec4 aInfo, aBend;
      out vec3 vWorldPos, vT, vB, vN; out vec2 vCell; flat out vec4 vInfo; flat out vec4 vBend;
      void main() {
        mat3 M = mat3(instanceMatrix);
        float w = max(length(M[0]), 1e-5), h = max(length(M[1]), 1e-5);
        vec3 T = M[0] / w, B = M[1] / h, N = normalize(cross(T, B));
        vec2 q = position.xy * 2.0; // the surface falls away with the square of the distance
        vWorldPos = (instanceMatrix * vec4(position.xy, 0.0, 1.0)).xyz - N * (aBend.x * q.x * q.x + aBend.y * q.y * q.y);
        float sx = 4.0 * aBend.x * q.x / w, sy = 4.0 * aBend.y * q.y / h;
        vN = normalize(N + T * sx + B * sy); vT = T - N * sx; vB = B - N * sy;
        vCell = uv; vInfo = aInfo; vBend = aBend;
        gl_Position = projectionMatrix * viewMatrix * vec4(vWorldPos, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      ${COMMON_LIGHTING_GLSL}
      ${MANOR_ROOM_LIGHT_GLSL}
      uniform sampler2D uImpactAtlas;
      in vec3 vWorldPos, vT, vB, vN; in vec2 vCell; flat in vec4 vInfo; flat in vec4 vBend;
      out vec4 fragColor;
      vec4 cell(vec2 q) { return texture(uImpactAtlas, (vInfo.yz + clamp(q, 0.02, 0.98)) * 0.25); }

      vec2 pomImpactUV(vec2 q, vec3 Vts, float depth, out float height) {
        vec2 stride = -Vts.xy / max(Vts.z, 0.25) * depth * 0.25;
        float at = 0.0, before = 0.0, h = cell(q).b, was = h;
        for (int i = 0; i < 4; i++) {
          if (at >= 1.0 - h) break;
          before = at; was = h;
          at += 0.25; q += stride;
          h = cell(q).b;
        }
        float over = max(0.0, at - (1.0 - h)), under = max(0.0, (1.0 - was) - before);
        float w = over / max(over + under, 1e-4);
        height = mix(h, was, w);
        return at > 0.0 ? q - stride * w : q;
      }
      float pomShadow(vec2 q, float height, vec3 Lts, float depth) {
        if (Lts.z <= 0.0) return 0.0;
        vec2 stride = Lts.xy / max(Lts.z, 0.12) * depth * 0.30;
        float cover = 0.0;
        for (int i = 1; i <= 3; i++) { float t = float(i) / 3.0; cover = max(cover, cell(q + stride * t).b - mix(height, 1.0, t) - 0.03); }
        return 1.0 - 0.85 * smoothstep(0.0, 0.16, cover);
      }

      // brass, iron, stone, wood, wax, cloth, glass, flesh
      const vec3 FRESH[8] = vec3[8](vec3(0.98, 0.78, 0.34), vec3(0.68, 0.70, 0.74), vec3(0.42, 0.39, 0.34), vec3(0.34, 0.22, 0.125), vec3(0.74, 0.54, 0.28), vec3(0.020, 0.014, 0.012), vec3(0.42, 0.47, 0.47), vec3(0.085, 0.010, 0.008));
      const vec3 ROUND[8] = vec3[8](vec3(0.025, 0.022, 0.020), vec3(0.025, 0.022, 0.020), vec3(0.40, 0.37, 0.33), vec3(0.10, 0.07, 0.05), vec3(0.66, 0.52, 0.32), vec3(0.030, 0.024, 0.022), vec3(0.50, 0.54, 0.54), vec3(0.060, 0.012, 0.010));
      const vec4 LOOK[8] = vec4[8]( // roughness inside, roughness round it, how far the ring covers, metal inside
        vec4(0.14, 0.88, 0.78, 1.0), vec4(0.17, 0.88, 0.78, 1.0), vec4(0.94, 0.96, 0.42, 0.0), vec4(0.85, 0.70, 0.55, 0.0), vec4(0.26, 0.58, 0.55, 0.0), vec4(0.96, 0.95, 0.55, 0.0), vec4(0.10, 0.45, 0.45, 0.0), vec4(0.30, 0.55, 0.60, 0.0));

      void main() {
        int kind = int(vInfo.x + 0.5);
        vec3 V = normalize(uCameraPos - vWorldPos), N0 = normalize(vN), T = normalize(vT - N0 * dot(vT, N0)), B = normalize(cross(N0, T));
        if (dot(V, N0) < 0.02) discard;
        float height;
        vec2 q = pomImpactUV(vCell, vec3(dot(V, T), dot(V, B), dot(V, N0)), vBend.z, height);
        vec4 tex = cell(q);
        float zone = tex.a;
        if (zone < 0.03) discard;
        float core = smoothstep(0.56, 0.70, zone), rim = smoothstep(0.36, 0.44, zone) * (1.0 - core), halo = clamp(zone / 0.38, 0.0, 1.0);
        vec4 look = LOOK[kind];
        vec3 n = tex.rgb * 2.0 - 1.0;
        n.z = sqrt(max(0.05, 1.0 - dot(n.xy, n.xy)));
        vec3 N = normalize(T * n.x + B * n.y + N0 * n.z);
        float bare = max(core, rim * look.w); // on metal the torn lip is bright too
        vec3 albedo = mix(ROUND[kind], FRESH[kind] * (kind == 2 || kind == 3 ? 0.35 + 0.85 * height : 1.0), max(bare, rim * 0.6));
        float rough = mix(look.y, look.x, bare), metal = look.w * bare, ao = mix(0.12, 1.0, smoothstep(0.02, 0.72, height));
        float alpha = max(max(core, rim * 0.92), halo * halo * look.z * (vBend.w > 0.5 ? 0.0 : 1.0));
        vec3 F0 = mix(vec3(0.04), albedo, metal);

        float chShadow = manorChandelierShadow(vWorldPos, N0);
        vec3 diff = vec3(0.0), spec = vec3(0.0);
        manorRoomDirect(vWorldPos, N, V, albedo, rough, metal, F0, 0.022, chShadow, diff, spec);
        vec3 col = (diff + spec) * ao;
        float NoV = max(dot(N, V), 0.0);
        vec3 F = F_Schlick(NoV, F0), irrad = sampleMultiBounceGI(vWorldPos, N);
        col += (1.0 - F) * (1.0 - metal) * albedo / PI * irrad * ao;
        col += roomReflection(vWorldPos, N, V, rough, F0, irrad, ao, F * sampleMultiBounceGI(vWorldPos, reflect(-V, N)) * mix((1.0 - rough) * (1.0 - rough) * 0.28, (1.0 - rough * 0.72) * 0.55, metal) * ao);
        if (uHandEnabled > 0.5) {
          vec3 L = normalize(uHandPos - vWorldPos), hd = vec3(0.0), hs = vec3(0.0);
          float shade = mix(0.05, 1.0, sampleSpotShadowPCF(uHandShadowMat, vec2(0.5, 1.0), vWorldPos, N0, uHandPos, 12.0, 0.0038, 0.022))
            * pomShadow(q, height, vec3(dot(L, T), dot(L, B), dot(L, N0)), vBend.z);
          evalPointBRDF(vWorldPos, N, V, albedo, rough, metal, F0, uHandPos, uHandCol * shade * handCone(vWorldPos), 0.020, hd, hs);
          if (kind == 4) hd += albedo * vec3(1.0, 0.42, 0.08) * uHandCol * shade * handCone(vWorldPos) * 0.10 * core / (dot(uHandPos - vWorldPos, uHandPos - vWorldPos) + 0.05); // light inside the wax
          col += hd + hs;
        }
        // The lip of a fresh hole in metal glows for most of a second.
        float age = uTime - vInfo.w;
        if (kind < 2 && age >= 0.0 && age < 0.9) {
          float lip = smoothstep(0.55, 0.88, height) * smoothstep(0.38, 0.55, zone);
          col += vec3(1.0, 0.36, 0.07) * exp(-age * 3.8) * (1.0 - smoothstep(0.7, 0.9, age)) * lip * (vBend.w > 0.5 ? 6.5 : 10.5);
          alpha = max(alpha, lip * exp(-age * 3.8));
        }
        fragColor = vec4(col, clamp(alpha, 0.0, 1.0));
      }`,
  });
}

// ---- packed maps ----
const _packed = new WeakMap(); // image -> Map(key -> texture), so materials that share a texture set share one ORM

const _MASK = { r: '#ff0000', g: '#00ff00', b: '#0000ff', rg: '#ffff00' };

/** Adds up `[image, 'r'|'g'|'b'|'rg']` layers (each masked to its channels) in a canvas. No per-pixel JavaScript. */
function packLayers(layers, fill = null) {
  const w = Math.max(...layers.map(([img]) => img.width)), h = Math.max(...layers.map(([img]) => img.height));
  const make = () => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
  const out = make(), tmp = make();
  const og = out.getContext('2d'), tg = tmp.getContext('2d');
  og.fillStyle = fill || '#000';
  og.fillRect(0, 0, w, h);
  og.globalCompositeOperation = 'lighter';
  for (const [img, ch] of layers) {
    tg.globalCompositeOperation = 'source-over';
    tg.drawImage(img, 0, 0, w, h);
    tg.globalCompositeOperation = 'multiply';
    tg.fillStyle = _MASK[ch];
    tg.fillRect(0, 0, w, h);
    og.drawImage(tmp, 0, 0);
  }
  tmp.width = tmp.height = 0;
  return out;
}

function packedTexture(image, like) {
  const t = image instanceof HTMLCanvasElement ? new THREE.CanvasTexture(image) : new THREE.DataTexture(image.data, image.width, image.height);
  t.colorSpace = THREE.NoColorSpace;
  t.wrapS = like?.wrapS ?? THREE.RepeatWrapping;
  t.wrapT = like?.wrapT ?? THREE.RepeatWrapping;
  t.anisotropy = like?.anisotropy ?? 1;
  t.needsUpdate = true;
  return t;
}

/**
 * One texture from an AO map, a roughness map, a metalness constant, and an optional height map:
 * R = AO, G = roughness, B = metalness, A = height (255 when omitted).
 * Takes loaded THREE.Textures or bare images (img, canvas, or `{ data, width, height }` RGBA8). Results are cached.
 */
export function createPackedORMFromMaps(ao, rough, metalScalar = 0, height = null) {
  const aoImg = ao.isTexture ? ao.image : ao, roughImg = rough.isTexture ? rough.image : rough;
  const hImg = height ? (height.isTexture ? height.image : height) : null;
  let byRough = _packed.get(aoImg);
  if (!byRough) _packed.set(aoImg, byRough = new Map());
  const rKey = rough.isTexture ? rough.source.uuid : THREE.MathUtils.generateUUID();
  const hKey = hImg ? (height.isTexture ? height.source.uuid : THREE.MathUtils.generateUUID()) : '';
  const key = `${rKey}|${metalScalar}|${hKey}`;
  if (byRough.has(key)) return byRough.get(key);
  const m = Math.round(THREE.MathUtils.clamp(metalScalar, 0, 1) * 255);
  let image;
  if (aoImg.data && roughImg.data && (!hImg || hImg.data)) {
    if (aoImg.width !== roughImg.width || aoImg.height !== roughImg.height || (hImg && (hImg.width !== aoImg.width || hImg.height !== aoImg.height))) {
      throw new Error('createPackedORMFromMaps: raw images differ in size');
    }
    const data = new Uint8Array(aoImg.data.length);
    for (let i = 0; i < data.length; i += 4) {
      data[i] = aoImg.data[i];
      data[i + 1] = roughImg.data[i];
      data[i + 2] = m;
      data[i + 3] = hImg ? hImg.data[i] : 255;
    }
    image = { data, width: aoImg.width, height: aoImg.height };
  } else if (hImg) {
    // Write alpha directly through ImageData so the 2D canvas never premultiplies RGB by height.
    const w = Math.max(aoImg.width, roughImg.width, hImg.width);
    const h = Math.max(aoImg.height, roughImg.height, hImg.height);
    const sample = (img) => {
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      const ctx = c.getContext('2d');
      ctx.drawImage(img, 0, 0, w, h);
      const d = ctx.getImageData(0, 0, w, h).data;
      c.width = c.height = 0;
      return d;
    };
    const ad = sample(aoImg), rd = sample(roughImg), hd = sample(hImg);
    const out = document.createElement('canvas');
    out.width = w; out.height = h;
    const og = out.getContext('2d');
    const id = og.createImageData(w, h);
    const od = id.data;
    for (let i = 0; i < od.length; i += 4) {
      od[i] = ad[i];
      od[i + 1] = rd[i];
      od[i + 2] = m;
      od[i + 3] = hd[i];
    }
    og.putImageData(id, 0, 0);
    image = out;
  } else {
    image = packLayers([[aoImg, 'r'], [roughImg, 'g']], `rgb(0,0,${m})`);
  }
  const tex = packedTexture(image, rough.isTexture ? rough : null);
  tex.name = hImg ? 'packed-ormh' : 'packed-orm';
  byRough.set(key, tex);
  return tex;
}

/** The floor's rubble layer in one texture: RG = normal xy (z is rebuilt), B = roughness. */
function packNormalRough(normal, rough) {
  const tex = packedTexture(packLayers([[normal.image, 'rg'], [rough.image, 'b']]), normal);
  tex.name = 'packed-normal-rough';
  return tex;
}

/** The palazzo's standard surface from separate maps. The maps must have finished loading: AO and roughness get packed. */
export function createManorSurfaceMaterial(sharedUniforms, opts) {
  const metallic = opts.metallic ?? 0;
  let map = opts.albedo, normalMap = opts.normal, orm = createPackedORMFromMaps(opts.ao, opts.roughness, metallic);
  if (opts.uvScale) {
    // A clone shares the image and its upload, but has its own transform.
    [map, normalMap, orm] = [map, normalMap, orm].map((t) => {
      const c = t.clone();
      c.repeat.set(...opts.uvScale);
      return c;
    });
  }
  const strength = opts.normalStrength ?? 1;
  const mat = new THREE.MeshPhysicalMaterial({
    side: opts.doubleSided ? THREE.DoubleSide : THREE.FrontSide,
    color: opts.tint ?? 0xffffff,
    map,
    normalMap,
    normalScale: new THREE.Vector2(strength, strength),
    aoMap: orm, roughnessMap: orm, metalnessMap: orm,
    roughness: opts.roughScale ?? 1,
    metalness: 1, // the packed blue channel carries the value
    sheen: opts.sheen ?? 0,
    sheenColor: 0xffffff,
    sheenRoughness: opts.sheenRoughness ?? 0.6,
    clearcoat: opts.clearcoat ?? 0,
    clearcoatRoughness: opts.clearcoatRoughness ?? 0.2,
    ...(opts.iridescence ? { iridescence: opts.iridescence, iridescenceIOR: opts.iridescenceIOR, iridescenceThicknessRange: opts.iridescenceThicknessRange } : {}),
  });
  return patchManorPhysicalMaterial(mat, sharedUniforms, {
    isFloor: opts.isFloor,
    isMetal: metallic >= 0.5,
    brushed: opts.brushed,
    sssWrap: opts.sssWrap,
    reveal: opts.reveal,
    revealChalk: opts.revealChalk,
    ...(opts.isFloor ? {
      rubbleAlbedo: opts.rubbleAlbedo,
      rubbleNormalRough: packNormalRough(opts.rubbleNormal, opts.rubbleRough),
      floorCausticAo: opts.floorCausticAo,
    } : {}),
  });
}

// =============================================================================
// 2. BAROQUE GILDED BRONZE / ORMOLU METALWORK MATERIAL (Molten Gold Rims vs Oxidized Bronze)
// =============================================================================
export function createOrmoluMetalMaterial(sharedUniforms, textures, isWroughtIron = false) {
  let map = textures.albedo, normalMap = textures.normal;
  let orm = createPackedORMFromMaps(textures.ao, textures.roughness, isWroughtIron ? 0.84 : 0.9, textures.height);
  [map, normalMap, orm] = [map, normalMap, orm].map((t) => {
    const c = t.clone();
    c.repeat.set(2.2, 2.2);
    return c;
  });
  const mat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    map,
    normalMap,
    normalScale: new THREE.Vector2(1.25, 1.25),
    aoMap: orm,
    roughnessMap: orm,
    metalnessMap: orm,
    roughness: 1,
    metalness: 1,
  });
  return patchManorPhysicalMaterial(mat, sharedUniforms, {
    isMetal: true,
    ormolu: isWroughtIron ? 'iron' : 'gold',
  });
}

// =============================================================================
// 3. SCULPTED AGED MELTED BEESWAX MATERIAL WITH PHYSICAL SUBSURFACE SCATTERING
// =============================================================================
export function createMeltedBeeswaxMaterial(sharedUniforms, textures) {
  const orm = createPackedORMFromMaps(textures.ao, textures.roughness, 0, textures.height);
  const mat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    map: textures.albedo,
    normalMap: textures.normal,
    normalScale: new THREE.Vector2(1.45, 1.45),
    aoMap: orm,
    roughnessMap: orm,
    metalnessMap: orm,
    roughness: 1,
    metalness: 0,
  });
  return patchManorPhysicalMaterial(mat, sharedUniforms, {
    isMetal: false,
    beeswax: true,
  });
}

// =============================================================================
// 4. CHARRED CURVED WICK WITH GLOWING 1100K RED-ORANGE EMBER TIP
// =============================================================================
export function createCharredWickMaterial(sharedUniforms) {
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: { ...sharedUniforms },
    vertexShader: /* glsl */ `
      out float vH;
      void main() {
        vH = clamp((position.y + 0.005) / 0.0185, 0.0, 1.0);
        vec4 wp;
        #ifdef USE_INSTANCING
          wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
        #else
          wp = modelMatrix * vec4(position, 1.0);
        #endif
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      in float vH;
      uniform float uStudio;
      out vec4 fragColor;
      void main() {
        vec3 soot = vec3(0.015, 0.012, 0.010);
        // Glowing charred ember tip right at top of curved cotton wick (matching image_5.png!)
        float ember = smoothstep(0.68, 1.0, vH);
        vec3 col = mix(soot, vec3(3.6, 0.42, 0.03), ember * ember);
        if (uStudio > 0.5) col = pow(col / (1.0 + col * 0.30), vec3(1.0 / 2.2));
        fragColor = vec4(col, 1.0);
      }
    `,
  });
}

// =============================================================================
// 5. VOLUMETRIC BLACKBODY CANDLE FIRE SHADER (Blue Collar -> Deep Orange -> Incandescent Core)
// =============================================================================
export function createCandleFlameMaterial(sharedUniforms) {
  const mat = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: { ...sharedUniforms },
    vertexShader: /* glsl */ `
      in float aFlamePhase;
      in float aFlamePower;
      uniform float uTime;

      out float vH;
      out float vViewDot;
      out float vPower;
      out float vFlicker;

      void main() {
        float h = uv.y; // 0 at wick root -> 1 at flickering flame tip
        float t = uTime;
        float ph = aFlamePhase;

        // Multi-harmonic natural candle convection flicker & draft sway
        float swayX = (0.0024 * sin(t * 5.8 + ph) + 0.0014 * sin(t * 13.4 + ph * 1.9)) * pow(h, 1.5);
        float swayZ = (0.0020 * cos(t * 4.9 + ph * 1.3) + 0.0012 * cos(t * 11.7 + ph * 2.7)) * pow(h, 1.5);
        float stretchY = 1.0 + 0.08 * sin(t * 7.6 + ph) + 0.045 * sin(t * 17.2 + ph * 2.3);

        vec3 p = position;
        p.y *= stretchY;
        p.x += swayX;
        p.z += swayZ;

        vec4 wp;
        vec3 wn;
        #ifdef USE_INSTANCING
          wp = modelMatrix * instanceMatrix * vec4(p, 1.0);
          wn = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
        #else
          wp = modelMatrix * vec4(p, 1.0);
          wn = normalize(mat3(modelMatrix) * normal);
        #endif

        vec3 V = normalize(cameraPosition - wp.xyz);
        vH = h;
        vViewDot = abs(dot(wn, V));
        vPower = aFlamePower;
        vFlicker = 0.90 + 0.10 * sin(t * 8.4 + ph) + 0.05 * sin(t * 19.1 + ph * 1.7);

        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      in float vH;
      in float vViewDot;
      in float vPower;
      in float vFlicker;

      uniform float uStudio;
      out vec4 fragColor;

      void main() {
        // Soft volumetric edge falloff so flame has NO hard polygon silhouette
        float radial = pow(clamp(vViewDot, 0.0, 1.0), 0.72);
        float coreMask = smoothstep(0.32, 0.92, vViewDot);

        // 1. Hollow dark wick zone right at center bottom (h < 0.14)
        float darkWickPocket = smoothstep(0.05, 0.22, vH);

        // 2. Translucent COBALT-BLUE CH/C2 chemiluminescence collar strictly at flame base (matching image_5 & image_6!)
        float blueZone = smoothstep(0.0, 0.04, vH) * (1.0 - smoothstep(0.08, 0.19, vH));
        vec3 blueFlame = vec3(0.16, 0.34, 3.60) * blueZone * (0.55 + 0.75 * (1.0 - coreMask)) * radial;

        // 3. Deep saturated FIRE-ORANGE outer mantle (1750K-1950K — true color of real fire!)
        float orangeEnv = smoothstep(0.08, 0.22, vH) * (1.0 - smoothstep(0.72, 1.0, vH));
        vec3 deepFireOrange = vec3(8.5, 1.55, 0.05) * orangeEnv * radial;

        // 4. Luminous AMBER-GOLD mid body
        float goldEnv = smoothstep(0.16, 0.38, vH) * (1.0 - smoothstep(0.68, 0.95, vH));
        vec3 goldenBody = vec3(15.0, 5.2, 0.45) * goldEnv * pow(radial, 1.45);

        // 5. Tight INCANDESCENT WARM-CREAM UPPER CORE
        float coreEnv = smoothstep(0.28, 0.54, vH) * (1.0 - smoothstep(0.64, 0.88, vH));
        vec3 hotCore = vec3(24.0, 12.2, 2.3) * coreEnv * coreMask * coreMask;

        // 6. Wispy deep-orange flickering tip
        float tipMask = smoothstep(0.75, 0.92, vH) * (1.0 - smoothstep(0.92, 1.0, vH));
        vec3 tipEmber = vec3(3.8, 0.48, 0.02) * tipMask * radial;

        vec3 fire = blueFlame + (deepFireOrange + goldenBody + hotCore + tipEmber) * darkWickPocket;
        fire *= vPower * vFlicker;

        float alpha = clamp((blueZone * 0.80 + orangeEnv + tipMask * 0.65) * radial, 0.0, 1.0);
        if (uStudio > 0.5) {
          // Examine view and bag icons: the HDR fire is tone mapped like every other studio shader.
          // Blending is (SRC_ALPHA, ONE), so output sqrt(alpha) and light / sqrt(alpha): the target then
          // receives premultiplied light C and coverage alpha, which the icon readback un-premultiplies.
          vec3 lit = pow(fire / (1.0 + fire * 0.30), vec3(1.0 / 2.2)) * alpha;
          float a = sqrt(alpha);
          fragColor = vec4(lit / max(a, 1e-4), a);
          return;
        }
        fragColor = vec4(fire * alpha, alpha);
      }
    `,
  });
  // Read by the examiner: soft halo behind the flame, standing in for the room's bloom pass.
  mat.userData.examineGlow = { color: [1.0, 0.55, 0.16], radius: 3.6, intensity: 1.15 };
  return mat;
}

/**
 * Camera-facing additive halo used only by the examine view and bag icons, where the room's screen-space
 * bloom does not run. One quad per emitter, a child of the emitter mesh, so it follows its transform and
 * scale. Drawn on top without depth test, like bloom. Output is premultiplied light plus coverage alpha.
 */
export function createExamineGlowMaterial(color, size, intensity) {
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneFactor,
    blendSrcAlpha: THREE.OneFactor,
    blendDstAlpha: THREE.OneFactor,
    uniforms: {
      uColor: { value: new THREE.Vector3(...color) },
      uSize: { value: size },
      uIntensity: { value: intensity },
    },
    vertexShader: /* glsl */ `
      uniform float uSize;
      out vec2 vP;
      void main() {
        vec4 vp = viewMatrix * vec4(modelMatrix[3].xyz, 1.0);
        vp.xy += position.xy * uSize * length(modelMatrix[0].xyz);
        vP = position.xy;
        gl_Position = projectionMatrix * vp;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform vec3 uColor;
      uniform float uIntensity;
      in vec2 vP;
      out vec4 fragColor;
      void main() {
        float d = length(vP);
        if (d >= 1.0) discard;
        float g = (exp(-d * d * 10.0) * 0.55 + exp(-d * 4.8) * 0.45) * (1.0 - smoothstep(0.55, 1.0, d));
        // A hot centre drifts toward cream, the wide halo stays orange.
        vec3 l = mix(uColor, vec3(1.0, 0.86, 0.6), exp(-d * d * 22.0) * 0.5) * g * uIntensity;
        l += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0 * step(0.002, g);
        l = max(l, vec3(0.0));
        fragColor = vec4(l, clamp(max(l.r, max(l.g, l.b)), 0.0, 1.0));
      }
    `,
  });
}

// =============================================================================
// 6. GENUINELY SEE-THROUGH REFRACTIVE LEAD-CRYSTAL SHADER (Two-Pass Scene Grab, IOR 1.62, Abbe 35)
// =============================================================================
export function createRefractCrystalMaterial(sharedUniforms, refractionTex) {
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    transparent: false,
    depthWrite: true,
    side: THREE.FrontSide,
    uniforms: {
      ...sharedUniforms,
      uRefractionTex: { value: refractionTex },
      uResolution: { value: new THREE.Vector2(1280, 720) },
    },
    vertexShader: /* glsl */ `
      out vec3 vWorldPos;
      out vec3 vWorldNormal;
      out vec3 vViewNormal;

      void main() {
        vec4 wp;
        vec3 wn;
        #ifdef USE_INSTANCING
          wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
          wn = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
        #else
          wp = modelMatrix * vec4(position, 1.0);
          wn = normalize(mat3(modelMatrix) * normal);
        #endif
        vWorldPos = wp.xyz;
        vWorldNormal = wn;
        vViewNormal = normalize(mat3(viewMatrix) * wn);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      ${COMMON_LIGHTING_GLSL}
      uniform sampler2D uRefractionTex;
      uniform vec2 uResolution;

      in vec3 vWorldPos;
      in vec3 vWorldNormal;
      in vec3 vViewNormal;

      out vec4 fragColor;

      void main() {
        vec3 N = normalize(vWorldNormal);
        vec3 V = normalize(uCameraPos - vWorldPos);
        vec3 vN = normalize(vViewNormal);
        float NoV = max(dot(N, V), 0.001);

        // 1. TRUE SEE-THROUGH SCREEN-SPACE REFRACTION + SUBTLE WARM DISPERSION (Lead Crystal IOR=1.62)
        vec2 screenUV = gl_FragCoord.xy / uResolution;
        vec2 refractDir = vN.xy * (0.018 + 0.024 * (1.0 - NoV));
        vec2 uvR = clamp(screenUV - refractDir * 0.92, vec2(0.002), vec2(0.998));
        vec2 uvG = clamp(screenUV - refractDir * 1.00, vec2(0.002), vec2(0.998));
        vec2 uvB = clamp(screenUV - refractDir * 1.09, vec2(0.002), vec2(0.998));

        vec3 refractedBG = vec3(
          texture(uRefractionTex, uvR).r,
          texture(uRefractionTex, uvG).g,
          texture(uRefractionTex, uvB).b
        );

        // Water-clear lead crystal absorption: dark behind = crisp dark see-through glass (matching image_8 & image_9!)
        vec3 crystalTransmission = refractedBG * vec3(0.93, 0.90, 0.86);

        // 2. SCHLICK FRESNEL (IOR 1.62 -> F0 = 0.056) — transparent face center, bright mirrored bevel edges!
        float fresnel = 0.056 + (1.0 - 0.056) * pow(1.0 - NoV, 4.0);

        // 3. RAZOR-SHARP FRONT-FACET SPECULAR + DUAL INTERNAL-REFLECTION FIRE SPARKLES (matching image_8 & image_9!)
        vec3 directSparkle = vec3(0.0);
        vec3 internalCaustic = vec3(0.0);
        vec3 R_internal = normalize(reflect(-V, -N));

        for (int i = 0; i < NUM_CANDLES; i++) {
          vec3 Lvec = uCandlePos[i] - vWorldPos;
          float d2 = dot(Lvec, Lvec);
          vec3 L = Lvec * inversesqrt(d2 + 1e-5);
          float atten = 1.0 / (d2 + 0.032);

          float NoL = max(dot(N, L), 0.0);
          if (NoL > 0.0) {
            vec3 H = normalize(V + L);
            float NoH = max(dot(N, H), 0.0);
            float spec = manorD_GGX(NoH, 0.028) * 0.24;
            directSparkle += uCandleCol[i] * atten * spec * NoL;
          }

          // Internal prism bounce glint (warm golden-amber & champagne-diamond fire sparkles — ZERO green tint!)
          float intAlign = max(dot(R_internal, L), 0.0);
          float sharpInt = pow(intAlign, 56.0);
          float broadInt = pow(intAlign, 9.0) * 0.055;
          float prismPhase = dot(N, vec3(7.3, 11.1, 5.7));
          vec3 prismTint = vec3(
            1.15 + 0.12 * sin(prismPhase),
            0.96 + 0.06 * sin(prismPhase + 1.2),
            0.85 + 0.16 * cos(prismPhase)
          );
          internalCaustic += uCandleCol[i] * atten * (sharpInt * 2.8 * prismTint + broadInt);
        }

        if (uHandEnabled > 0.5) {
          vec3 Lvec = uHandPos - vWorldPos;
          float d2 = dot(Lvec, Lvec);
          vec3 L = Lvec * inversesqrt(d2 + 1e-4);
          vec3 H = normalize(V + L);
          float spec = manorD_GGX(max(dot(N, H), 0.0), 0.032) * 0.28;
          directSparkle += uHandCol * handCone(vWorldPos) / (d2 + 0.020) * spec * max(dot(N, L), 0.0);
        }

        vec3 envRefl = sampleMultiBounceGI(vWorldPos, reflect(-V, N)) * 0.42;

        vec3 color = crystalTransmission * (1.0 - fresnel * 0.60)
                   + envRefl * fresnel
                   + directSparkle * (0.32 + 0.68 * fresnel)
                   + internalCaustic * 0.85;

        if (uDebugPass == 5) color = N * 0.5 + 0.5;
        else if (uDebugPass == 7) color = refractedBG * 1.4 + vec3(0.0, fresnel * 0.6, 0.3);

        fragColor = vec4(color, 1.0);
      }
    `,
  });
}

// =============================================================================
// 7. VOLUMETRIC DUSTY MANOR AIR RAYMARCHER + FLOATING ILLUMINATED DUST MOTES
// =============================================================================
export function createVolumetricDustMaterial(sharedUniforms, depthTex) {
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    depthTest: false,
    depthWrite: false,
    uniforms: {
      ...sharedUniforms,
      uDepthTex: { value: depthTex },
      uInvProj: { value: new THREE.Matrix4() },
      uInvView: { value: new THREE.Matrix4() },
      uCameraNear: { value: 0.05 },
      uCameraFar: { value: 40.0 },
    },
    vertexShader: /* glsl */ `
      out vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = vec4(position.xy, 0.0, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform sampler2D uDepthTex;
      uniform mat4 uInvProj;
      uniform mat4 uInvView;
      uniform vec3 uCameraPos;
      uniform float uTime;
      uniform float uHandEnabled;
      uniform vec3 uHandPos;
      uniform vec3 uHandCol;
      uniform float uHandSpot;
      uniform vec3 uHandDir;
      uniform vec4 uVolCenter[8]; // the light pools the dust glows in, strongest rooms first; w = strength
${PORTAL_GLSL}
${MOON_GLSL}
      in vec2 vUv;
      out vec4 fragColor;

      float hash3(vec3 p) {
        p = fract(p * 0.3183099 + 0.1);
        p *= 17.0;
        return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
      }
      float noise3(vec3 x) {
        vec3 i = floor(x);
        vec3 f = fract(x);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(mix(hash3(i + vec3(0,0,0)), hash3(i + vec3(1,0,0)), f.x),
              mix(hash3(i + vec3(0,1,0)), hash3(i + vec3(1,1,0)), f.x), f.y),
          mix(mix(hash3(i + vec3(0,0,1)), hash3(i + vec3(1,0,1)), f.x),
              mix(hash3(i + vec3(0,1,1)), hash3(i + vec3(1,1,1)), f.x), f.y), f.z
        );
      }

      float phaseHG(float cosTheta, float g) {
        float g2 = g * g;
        return (1.0 - g2) / (4.0 * 3.14159265 * pow(max(0.001, 1.0 + g2 - 2.0 * g * cosTheta), 1.5));
      }

      vec3 worldPosFromDepth(vec2 uv, float depth) {
        vec4 clip = vec4(uv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0);
        vec4 viewP = uInvProj * clip;
        viewP /= viewP.w;
        return (uInvView * viewP).xyz;
      }

      void main() {
        float depth = texture(uDepthTex, vUv).r;
        vec3 hitWorld = worldPosFromDepth(vUv, depth);
        vec3 rayVec = hitWorld - uCameraPos;
        float maxDist = min(length(rayVec), 14.0);
        vec3 rayDir = rayVec / max(length(rayVec), 1e-4);

        const int STEPS = 12;
        float stepLen = maxDist / float(STEPS);
        float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));

        vec3 accum = vec3(0.0);
        vec3 fireDustColor = vec3(1.0, 0.40, 0.09);

        for (int s = 0; s < STEPS; s++) {
          float t = (float(s) + jitter) * stepLen;
          vec3 p = uCameraPos + rayDir * t;

          float n = noise3(p * 0.85 + vec3(0.0, -uTime * 0.14, uTime * 0.05));
          // Localized dusty haze inside light pools — preserves deep dark corners!
          float density = 0.0068 * (0.40 + 1.05 * n);

          vec3 scatter = vec3(0.0);
          for (int k = 0; k < 8; k++) {
            if (uVolCenter[k].w <= 0.0) continue;
            vec3 toL = uVolCenter[k].xyz - p;
            float d2 = dot(toL, toL);
            if (d2 > 90.0 * uVolCenter[k].w || doorwayVisibility(p, uVolCenter[k].xyz) < 0.02) continue; // too far off to show
            vec3 L = toL * inversesqrt(d2 + 1e-4);
            float ph = phaseHG(dot(rayDir, L), 0.65);
            scatter += fireDustColor * (uVolCenter[k].w * ph / (d2 + 0.28));
          }

          if (uHandEnabled > 0.5) {
            vec3 toH = uHandPos - p;
            float d2h = dot(toH, toH);
            if (d2h > 0.015) {
              vec3 Lh = toH * inversesqrt(d2h);
              float beam = uHandSpot < 0.5 ? 1.0 : smoothstep(0.885, 0.975, dot(-Lh, uHandDir));
              scatter += uHandCol * (beam * (uHandSpot < 0.5 ? 0.24 : 0.08) * phaseHG(dot(rayDir, Lh), 0.58) / (d2h + 0.14));
            }
          }

          accum += scatter * density * stepLen;
          if (uMoonEnabled > 0.001) accum += uMoonColor * (moonMask(p) * uMoonEnabled * (0.35 + 0.9 * n) * (uMoonBars > 1.5 ? 0.0065 : 0.020) * stepLen);
        }

        fragColor = vec4(accum, 1.0);
      }
    `,
  });
}

export function createDustMotesMaterial(sharedUniforms) {
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { ...sharedUniforms },
    vertexShader: /* glsl */ `
      in float aSeed;
      uniform float uTime;
      uniform vec4 uVolCenter[8];
      out float vGlow;
      void main() {
        // Dust settles: each mote falls straight down, slowly (1 to 3.5 cm/s), and nothing moves it sideways. Any
        // to-and-fro term, however small, reads as swinging. At the end of its path it has faded out and is reborn higher up.
        float speed = 0.010 + 0.025 * fract(aSeed * 3.7);          // metres per second
        const float PATH = 2.6;                                    // metres fallen before a mote is recycled
        float u = fract((uTime * speed + aSeed * PATH * 11.0) / PATH);
        vec3 p = position - vec3(0.0, (u - 0.5) * PATH, 0.0);
        float life = sin(3.14159265 * u);
        life *= life;                                              // fades in and out over its whole path
        life *= smoothstep(0.12, 0.55, p.y) * (1.0 - smoothstep(4.2, 4.8, p.y)); // and thins out at floor and ceiling

        // Dust motes brighten dramatically near the collapsed chandelier fire core!
        float d2 = dot(p - vec3(-0.1, 1.05, -5.3), p - vec3(-0.1, 1.05, -5.3));
        vGlow = (1.0 / (d2 * 0.45 + 0.35)) * 0.78 * life;
        if (position.x < -3.92) { // Wing 2: the pools of light that are in sight
          vGlow = 0.0;
          for (int i = 0; i < 8; i++) { vec3 q = p - uVolCenter[i].xyz; if (uVolCenter[i].x < -3.92) vGlow += uVolCenter[i].w / (dot(q, q) * 0.9 + 0.35); }
          vGlow *= 0.5 * life;
        }

        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = clamp((14.0 + 16.0 * fract(aSeed * 3.1)) / max(0.5, -mv.z), 1.5, 5.5);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      in float vGlow;
      out vec4 fragColor;
      void main() {
        vec2 c = gl_PointCoord - 0.5;
        float r2 = dot(c, c);
        if (r2 > 0.25) discard;
        float soft = exp(-r2 * 18.0);
        fragColor = vec4(vec3(1.0, 0.55, 0.18) * soft * vGlow * 0.55, soft);
      }
    `,
  });
}

// =============================================================================
// 8. CUSTOM LINEAR HDR PIPELINE: BLOOM + 6-POINT CRYSTAL STAR GLARE + AGX FILMIC TONE MAPPING
// =============================================================================
export function createBloomExtractMaterial() {
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    depthTest: false,
    depthWrite: false,
    uniforms: {
      uSceneHDR: { value: null },
      uThreshold: { value: 1.35 },
    },
    vertexShader: /* glsl */ `
      out vec2 vUv;
      void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform sampler2D uSceneHDR;
      uniform float uThreshold;
      in vec2 vUv;
      out vec4 fragColor;
      void main() {
        vec3 c = texture(uSceneHDR, vUv).rgb;
        float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
        float soft = smoothstep(uThreshold * 0.65, uThreshold * 1.85, lum);
        // Clamp extreme fireflies so bloom stays silky & cinematic
        vec3 bloom = min(c * soft, vec3(18.0));
        fragColor = vec4(bloom, 1.0);
      }
    `,
  });
}

export function createKawaseBlurMaterial() {
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    depthTest: false,
    depthWrite: false,
    uniforms: {
      uTex: { value: null },
      uTexelSize: { value: new THREE.Vector2(1 / 640, 1 / 360) },
      uOffset: { value: 1.5 },
    },
    vertexShader: /* glsl */ `
      out vec2 vUv;
      void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform sampler2D uTex;
      uniform vec2 uTexelSize;
      uniform float uOffset;
      in vec2 vUv;
      out vec4 fragColor;
      void main() {
        vec2 o = uTexelSize * uOffset;
        vec3 s = texture(uTex, vUv).rgb * 4.0;
        s += texture(uTex, vUv + vec2( o.x,  o.y)).rgb;
        s += texture(uTex, vUv + vec2(-o.x,  o.y)).rgb;
        s += texture(uTex, vUv + vec2( o.x, -o.y)).rgb;
        s += texture(uTex, vUv + vec2(-o.x, -o.y)).rgb;
        s += texture(uTex, vUv + vec2( o.x * 2.0, 0.0)).rgb * 0.5;
        s += texture(uTex, vUv + vec2(-o.x * 2.0, 0.0)).rgb * 0.5;
        s += texture(uTex, vUv + vec2(0.0,  o.y * 2.0)).rgb * 0.5;
        s += texture(uTex, vUv + vec2(0.0, -o.y * 2.0)).rgb * 0.5;
        fragColor = vec4(s / 10.0, 1.0);
      }
    `,
  });
}

export function createAgxCompositeMaterial() {
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    depthTest: false,
    depthWrite: false,
    uniforms: {
      uSceneHDR: { value: null },
      uVolumetricTex: { value: null },
      uBloomTexA: { value: null },
      uBloomTexB: { value: null },
      uExposure: { value: 1.18 },
      uTime: { value: 0.0 },
      uDebugPass: { value: 0 },
      uResolution: { value: new THREE.Vector2(1280, 720) },
      uPostEnabled: { value: 1.0 },
      uSplitToneStrength: { value: 0.78 },
      uGrainStrength: { value: 0.015 },
      uVignetteStrength: { value: 1.05 },
      uChromaStrength: { value: 0.0055 },
      uBloomStrength: { value: 1.0 },
      uShadowToe: { value: 1.24 },
      uSsaoTex: { value: null },
      uSsaoEnabled: { value: 1.0 },
      uSsaoStrength: { value: 0.92 },
    },
    vertexShader: /* glsl */ `
      out vec2 vUv;
      void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform sampler2D uSceneHDR;
      uniform sampler2D uVolumetricTex;
      uniform sampler2D uBloomTexA;
      uniform sampler2D uBloomTexB;
      uniform float uExposure;
      uniform float uTime;
      uniform int uDebugPass;
      uniform vec2 uResolution;
      uniform float uPostEnabled;
      uniform float uSplitToneStrength;
      uniform float uGrainStrength;
      uniform float uVignetteStrength;
      uniform float uChromaStrength;
      uniform float uBloomStrength;
      uniform float uShadowToe;
      uniform sampler2D uSsaoTex;
      uniform float uSsaoEnabled;
      uniform float uSsaoStrength;

      in vec2 vUv;
      out vec4 fragColor;

      // True Troy Sobotka AgX Filmic Tone Mapping (Inset Matrix + Log2 Shaper + 6th-order Curve + Outset)
      vec3 agxDefaultContrastApprox(vec3 x) {
        vec3 x2 = x * x;
        vec3 x4 = x2 * x2;
        return + 15.5     * x4 * x2
               - 40.14    * x4 * x
               + 31.96    * x4
               - 6.868    * x2 * x
               + 0.4298   * x2
               + 0.1191   * x
               - 0.00232;
      }

      vec3 agxToneMap(vec3 val) {
        const mat3 agx_mat = mat3(
          0.842479062253094,  0.0423282422610123, 0.0423756549057051,
          0.0784335999999992, 0.878468636469772,  0.0784336,
          0.0792237451477643, 0.0791661274605434, 0.879142973793104
        );
        const mat3 agx_mat_inv = mat3(
           1.19687900512017,   -0.0528968517574562, -0.0529716355144438,
          -0.0980208811401368,  1.15190312990417,   -0.0980434501171241,
          -0.0990297440797205, -0.0989611768448433,  1.15107367264116
        );
        const float min_ev = -12.47393;
        const float max_ev = 4.026069;

        val = agx_mat * max(val, vec3(1e-6));
        val = clamp(log2(val), min_ev, max_ev);
        val = (val - min_ev) / (max_ev - min_ev);
        val = agxDefaultContrastApprox(val);
        val = agx_mat_inv * val;
        vec3 lw = vec3(0.2126, 0.7152, 0.0722);
        float luma = dot(val, lw);
        val = mix(vec3(luma), val, 1.10);
        return clamp(val, 0.0, 1.0);
      }

      // Subtle 6-point crystal lens diffraction star glare on pinpoint HDR glints
      vec3 crystalStarGlare(vec2 uv) {
        vec2 px = 1.0 / uResolution;
        vec3 star = vec3(0.0);
        vec2 dirs[3];
        dirs[0] = vec2(1.0, 0.0);
        dirs[1] = vec2(0.5, 0.866025);
        dirs[2] = vec2(-0.5, 0.866025);
        for (int d = 0; d < 3; d++) {
          for (int k = 1; k <= 4; k++) {
            float w = exp(-float(k) * 0.55) * 0.045;
            vec2 off = dirs[d] * px * float(k) * 4.5;
            vec3 a = max(texture(uBloomTexA, uv + off).rgb - vec3(1.8), vec3(0.0));
            vec3 b = max(texture(uBloomTexA, uv - off).rgb - vec3(1.8), vec3(0.0));
            star += (a + b) * w;
          }
        }
        return star;
      }

      void main() {
        vec2 centered = vUv - 0.5;
        float r2 = dot(centered, centered);

        // Edge-only optical lens chromatic aberration (center stays razor-sharp)
        float caMask = smoothstep(0.04, 0.42, r2) * uPostEnabled;
        vec2 caOff = centered * r2 * uChromaStrength * caMask;
        vec3 scene = vec3(
          texture(uSceneHDR, vUv + caOff).r,
          texture(uSceneHDR, vUv).g,
          texture(uSceneHDR, vUv - caOff).b
        );

        vec3 vol = texture(uVolumetricTex, vUv).rgb;
        vec3 bloomTight = texture(uBloomTexA, vUv).rgb;
        vec3 bloomWide = texture(uBloomTexB, vUv).rgb;
        vec3 star = max(bloomWide.r, bloomTight.r) > 0.03 ? crystalStarGlare(vUv) : vec3(0.0); // 24 reads, for bright spots only

        // Render-Pass Inspector bypasses tone mapping for technical maps
        if (uDebugPass == 4 || uDebugPass == 5 || uDebugPass == 6 || uDebugPass == 7 || uDebugPass == 10) {
          vec3 dbg = texture(uSceneHDR, vUv).rgb;
          if (uDebugPass == 4 || uDebugPass == 10) dbg = pow(clamp(dbg, 0.0, 1.0), vec3(1.0 / 2.2));
          fragColor = vec4(dbg, 1.0);
          return;
        }
        if (uDebugPass == 8) {
          vec3 vOnly = agxToneMap(vol * 5.0 * uExposure);
          fragColor = vec4(pow(vOnly, vec3(1.0 / 2.2)), 1.0);
          return;
        }
        if (uDebugPass == 9) {
          float aoDbg = texture(uSsaoTex, vUv).r;
          fragColor = vec4(vec3(pow(clamp(aoDbg, 0.0, 1.0), 1.0 / 2.2)), 1.0);
          return;
        }

        float ssao = 1.0;
        if (uDebugPass == 0 && uSsaoEnabled > 0.5) {
          float rawAo = texture(uSsaoTex, vUv).r;
          float lum = dot(scene, vec3(0.2126, 0.7152, 0.0722));
          float emissiveProtect = smoothstep(1.2, 3.8, lum);
          ssao = mix(mix(1.0, rawAo, uSsaoStrength), 1.0, emissiveProtect);
        }

        // Full Linear HDR Composition
        vec3 hdr = scene * ssao;
        float bloomW = uPostEnabled * uBloomStrength;
        if (uDebugPass == 0) {
          hdr += vol * 0.85 + (bloomTight * 0.20 + bloomWide * 0.11 + star * 0.48) * bloomW;
        } else if (uDebugPass == 1) {
          hdr += bloomTight * 0.12 * bloomW;
        }

        vec3 mapped = agxToneMap(hdr * uExposure);

        // Deeper RE4 Remake shadow toe (pushes near-darkness toward true black)
        float toe = mix(1.14, uShadowToe, uPostEnabled);
        mapped = pow(mapped, vec3(toe));

        // RE4 Remake Split-Tone Grade: quieter shadows, warm amber-gold highlights
        float luma = dot(mapped, vec3(0.2126, 0.7152, 0.0722));
        float shadowMask = 1.0 - smoothstep(0.03, 0.43, luma);
        float highMask = smoothstep(0.32, 0.88, luma);
        // Shadows give up some of the flame's orange, never the colour of the thing: stronger and bluer than this, waxed wood
        // turned mauve and ochre silk grey-pink.
        vec3 coolShadow = mix(mapped, vec3(luma) * vec3(0.90, 1.00, 0.90), 0.42);
        // Subtle deep shadow floor tint so near-blacks read cool slate rather than muddy brown
        coolShadow += vec3(0.002, 0.004, 0.007) * smoothstep(0.005, 0.08, luma) * (1.0 - smoothstep(0.08, 0.28, luma));
        vec3 warmHigh = mapped * vec3(1.05, 0.99, 0.90);
        vec3 graded = mix(mapped, coolShadow, shadowMask * uSplitToneStrength * uPostEnabled);
        graded = mix(graded, warmHigh, highMask * 0.35 * uSplitToneStrength * uPostEnabled);
        mapped = clamp(graded, 0.0, 1.0);

        // Photographic lens vignette & fine animated cinema film grain
        float vig = 1.0 - r2 * uVignetteStrength * uPostEnabled;
        mapped *= clamp(vig, 0.16, 1.0);

        float grain = fract(sin(dot(gl_FragCoord.xy + fract(uTime) * 137.0, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
        mapped += grain * uGrainStrength * uPostEnabled;

        vec3 srgb = pow(clamp(mapped, 0.0, 1.0), vec3(1.0 / 2.2));
        fragColor = vec4(srgb, 1.0);
      }
    `,
  });
}

// =============================================================================
// 9. ZONE B & C EMISSIVE SHADERS: ANIMATED HEARTH FIRE, WARM BULBS & AMBER GLASS
// =============================================================================
export function createHearthFireMaterial(sharedUniforms) {
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: { ...sharedUniforms },
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform float uHearthFlicker;
      out vec2 vUv;
      out vec3 vLocalPos;
      void main() {
        vUv = uv;
        vLocalPos = position;
        vec3 p = position;
        float h = clamp(p.y + 0.5, 0.0, 1.0);
        p.y = -0.5 + (p.y + 0.5) * (0.28 + 0.72 * uHearthFlicker); // a starved fire sinks, a surge leaps
        // Turbulent rising convection dance on hearth flame tongues
        p.x += sin(uTime * 9.5 + p.y * 8.0 + modelMatrix[3].x * 11.0) * 0.14 * h * h;
        p.z += cos(uTime * 11.2 + p.y * 7.0 + modelMatrix[3].z * 9.0) * 0.10 * h * h;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform float uTime;
      uniform float uHearthFlicker;
      in vec2 vUv;
      in vec3 vLocalPos;
      out vec4 fragColor;
      void main() {
        float h = clamp(vLocalPos.y + 0.5, 0.0, 1.0);
        float turb = 0.55 + 0.45 * sin(vLocalPos.x * 16.0 + uTime * 11.0 + vLocalPos.z * 12.0) * cos(h * 10.0 - uTime * 15.0);
        float alpha = smoothstep(0.0, 0.14, h) * (1.0 - pow(h, 1.25)) * turb;
        // Planckian hearth fire: incandescent gold-white base -> fiery amber-orange -> crimson tips
        vec3 core = vec3(1.0, 0.86, 0.42) * 14.0;
        vec3 mid  = vec3(1.0, 0.36, 0.05) * 9.5;
        vec3 tip  = vec3(0.88, 0.14, 0.01) * 3.8;
        vec3 col = mix(core, mid, smoothstep(0.08, 0.52, h));
        col = mix(col, tip, smoothstep(0.52, 0.96, h));
        fragColor = vec4(col * alpha * min(uHearthFlicker, 1.4), alpha);
      }
    `,
  });
}

export function createWarmEmitterMaterial(sharedUniforms) {
  const mat = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { ...sharedUniforms },
    vertexShader: /* glsl */ `
      out vec3 vNormal;
      out vec3 vViewDir;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vNormal = normalize(mat3(modelMatrix) * normal);
        vViewDir = normalize(cameraPosition - wp.xyz);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform float uTime;
      uniform float uStudio;
      in vec3 vNormal;
      in vec3 vViewDir;
      out vec4 fragColor;
      void main() {
        float fres = pow(max(dot(normalize(vNormal), normalize(vViewDir)), 0.0), 1.4);
        float pulse = 1.0 + 0.04 * sin(uTime * 8.5);
        vec3 col = mix(vec3(1.0, 0.42, 0.08) * 4.5, vec3(1.0, 0.86, 0.52) * 14.0, fres) * pulse;
        if (uStudio > 0.5) col = pow(col / (1.0 + col * 0.30), vec3(1.0 / 2.2));
        fragColor = vec4(col, 1.0);
      }
    `,
  });
  // Read by the examiner: it adds a soft halo behind this emitter (see createExamineGlowMaterial).
  mat.userData.examineGlow = { color: [1.0, 0.62, 0.25], radius: 8.0, intensity: 1.4 };
  return mat;
}

export function createAmberGlassMaterial(sharedUniforms) {
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: { ...sharedUniforms },
    vertexShader: /* glsl */ `
      out vec2 vUv;
      out vec3 vNormal;
      out vec3 vViewDir;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vNormal = normalize(mat3(modelMatrix) * normal);
        vViewDir = normalize(cameraPosition - wp.xyz);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      in vec2 vUv;
      in vec3 vNormal;
      in vec3 vViewDir;
      out vec4 fragColor;
      void main() {
        float rim = 1.0 - abs(dot(normalize(vNormal), normalize(vViewDir)));
        float grad = smoothstep(0.0, 0.85, 1.0 - vUv.y);
        vec3 col = mix(vec3(0.85, 0.34, 0.07) * 1.8, vec3(1.0, 0.68, 0.24) * 4.2, grad) * (0.75 + 0.45 * rim);
        fragColor = vec4(col, 0.88);
      }
    `,
  });
}

// Static glowing ember coal bed (ZERO vertex displacement — fixes the wobbling box under hearth fire!)
export function createEmberBedMaterial(sharedUniforms) {
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: { ...sharedUniforms },
    vertexShader: /* glsl */ `
      out vec3 vLocalPos;
      out vec3 vNormal;
      void main() {
        vLocalPos = position;
        vNormal = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform float uTime;
      uniform float uHearthFlicker;
      in vec3 vLocalPos;
      in vec3 vNormal;
      out vec4 fragColor;
      void main() {
        float crack = sin(vLocalPos.x * 42.0) * cos(vLocalPos.z * 38.0) + 0.5 * sin(vLocalPos.x * 91.0 - vLocalPos.z * 73.0);
        float glow = smoothstep(-0.25, 0.65, crack);
        float pulse = 0.78 + 0.22 * sin(uTime * 5.3 + vLocalPos.x * 12.0);
        vec3 ash = vec3(0.025, 0.015, 0.010);
        vec3 coal = mix(vec3(0.95, 0.14, 0.01) * 2.5, vec3(1.0, 0.52, 0.08) * 6.5, glow * pulse);
        fragColor = vec4(mix(ash, coal * (0.45 + 0.55 * uHearthFlicker), glow), 1.0);
      }
    `,
  });
}

// =============================================================================
// 11. PHASE 2: SHADOW MAP DEPTH PASS (Omnidirectional Cubemaps + Spot Atlas)
// =============================================================================
export function createShadowDepthMaterial() {
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    side: THREE.DoubleSide,
    depthTest: true,
    depthWrite: true,
    uniforms: {
      uShadowLightPos: { value: new THREE.Vector3() },
      uShadowFar: { value: 15.0 },
      uPack16: { value: 0.0 }, // 1: write the depth as 16 bits into both RG and BA (the caller masks one pair off)
    },
    vertexShader: /* glsl */ `
      #include <skinning_pars_vertex>
      out vec3 vWorldPos;
      void main() {
        vec3 transformed = vec3(position);
        #ifdef USE_SKINNING
          #include <skinbase_vertex>
          #include <skinning_vertex>
        #endif
        vec4 wp;
        #ifdef USE_INSTANCING
          wp = modelMatrix * instanceMatrix * vec4(transformed, 1.0);
        #else
          wp = modelMatrix * vec4(transformed, 1.0);
        #endif
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform vec3 uShadowLightPos;
      uniform float uShadowFar;
      uniform float uPack16;

      in vec3 vWorldPos;
      out vec4 fragColor;

      vec4 packDepth24(float d) {
        float total = clamp(floor(clamp(d, 0.0, 1.0) * 16581375.0 + 0.5), 0.0, 16581375.0);
        float b0 = floor(total / 65025.0 + 1e-6);
        float rem1 = total - b0 * 65025.0;
        float b1 = floor(rem1 / 255.0 + 1e-6);
        float b2 = rem1 - b1 * 255.0;
        return vec4(b0 / 255.0, b1 / 255.0, b2 / 255.0, 1.0);
      }

      void main() {
        float dist = length(vWorldPos - uShadowLightPos);
        float d = clamp(dist / max(uShadowFar, 0.01), 0.0, 1.0);
        fragColor = packDepth24(d);
        if (uPack16 > 0.5) fragColor = vec2(floor(d * 255.0) / 255.0, fract(d * 255.0)).xyxy;
      }
    `,
  });
}

// =============================================================================
// 12. PHASE 2: HALF-RES SCREEN-SPACE HORIZON / GTAO PASS
// =============================================================================
export function createGtaoMaterial(depthTex) {
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    depthTest: false,
    depthWrite: false,
    uniforms: {
      uDepthTex: { value: depthTex },
      uProjMatrix: { value: new THREE.Matrix4() },
      uInvProjMatrix: { value: new THREE.Matrix4() },
      uResolution: { value: new THREE.Vector2(640, 360) },
      uRadius: { value: 0.72 },
      uBias: { value: 0.035 },
      uPower: { value: 1.45 },
    },
    vertexShader: /* glsl */ `
      out vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = vec4(position.xy, 0.0, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform sampler2D uDepthTex;
      uniform mat4 uProjMatrix;
      uniform mat4 uInvProjMatrix;
      uniform vec2 uResolution;
      uniform float uRadius;
      uniform float uBias;
      uniform float uPower;

      in vec2 vUv;
      out vec4 fragColor;

      vec3 getViewPos(vec2 uv) {
        float d = texture(uDepthTex, clamp(uv, vec2(0.001), vec2(0.999))).r;
        if (d >= 0.99995) return vec3(0.0, 0.0, -50.0);
        vec4 ndc = vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
        vec4 vp = uInvProjMatrix * ndc;
        return vp.xyz / max(vp.w, 1e-5);
      }

      float gtaoIGN(vec2 p) {
        return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
      }

      void main() {
        float centerD = texture(uDepthTex, vUv).r;
        if (centerD >= 0.99995) {
          fragColor = vec4(1.0);
          return;
        }

        vec3 P = getViewPos(vUv);
        float depthZ = -P.z;
        if (depthZ <= 0.04 || depthZ > 24.0) {
          fragColor = vec4(1.0, 1.0, 1.0, clamp(depthZ / 40.0, 0.0, 1.0));
          return;
        }

        vec2 px = 1.0 / uResolution;
        vec3 Pr = getViewPos(vUv + vec2(px.x, 0.0));
        vec3 Pl = getViewPos(vUv - vec2(px.x, 0.0));
        vec3 Pt = getViewPos(vUv + vec2(0.0, px.y));
        vec3 Pb = getViewPos(vUv - vec2(0.0, px.y));

        vec3 dPdx = (abs(Pr.z - P.z) < abs(P.z - Pl.z)) ? (Pr - P) : (P - Pl);
        vec3 dPdy = (abs(Pt.z - P.z) < abs(P.z - Pb.z)) ? (Pt - P) : (P - Pb);
        vec3 nRaw = cross(dPdx, dPdy);
        float nLen = length(nRaw);
        if (nLen < 1e-6) {
          fragColor = vec4(1.0, 1.0, 1.0, clamp(depthZ / 40.0, 0.0, 1.0));
          return;
        }
        vec3 N = nRaw / nLen;
        vec3 V = normalize(-P);
        if (dot(N, V) < 0.0) N = -N;

        float radiusPx = clamp(0.5 * uProjMatrix[1][1] * uResolution.y * uRadius / max(depthZ, 0.25), 3.0, 68.0);
        float noiseAng = gtaoIGN(gl_FragCoord.xy) * 6.2831853;
        float noiseStep = gtaoIGN(gl_FragCoord.xy + vec2(17.0, 31.0));

        const int N_DIRS = 6;
        const int N_STEPS = 3;
        float occ = 0.0;

        for (int i = 0; i < N_DIRS; i++) {
          float ang = noiseAng + (float(i) / float(N_DIRS)) * 6.2831853;
          vec2 dir = vec2(cos(ang), sin(ang)) * radiusPx * px;
          float rayOcc = 0.0;

          for (int s = 0; s < N_STEPS; s++) {
            float t = (float(s) + 0.25 + 0.65 * noiseStep) / float(N_STEPS);
            vec2 suv = vUv + dir * t;
            if (suv.x <= 0.001 || suv.x >= 0.999 || suv.y <= 0.001 || suv.y >= 0.999) continue;

            vec3 S = getViewPos(suv);
            vec3 diff = S - P;
            float d2 = dot(diff, diff);
            float distS = sqrt(d2 + 1e-6);
            if (distS >= uRadius) continue;

            float sinElev = dot(diff / distS, N) - uBias;
            float falloff = clamp(1.0 - d2 / (uRadius * uRadius), 0.0, 1.0);
            rayOcc = max(rayOcc, clamp(sinElev, 0.0, 1.0) * falloff);
          }
          occ += rayOcc;
        }

        occ /= float(N_DIRS);
        float distFade = 1.0 - smoothstep(14.0, 23.0, depthZ);
        float ao = mix(1.0, clamp(pow(clamp(1.0 - occ * 1.28, 0.0, 1.0), uPower), 0.18, 1.0), distFade);
        fragColor = vec4(ao, ao, ao, clamp(depthZ / 40.0, 0.0, 1.0));
      }
    `,
  });
}

// =============================================================================
// 13. PHASE 2: DEPTH-AWARE SEPARABLE BILATERAL GTAO BLUR
// =============================================================================
export function createGtaoBlurMaterial() {
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    depthTest: false,
    depthWrite: false,
    uniforms: {
      uTex: { value: null },
      uDirection: { value: new THREE.Vector2(1.0 / 640.0, 0.0) },
    },
    vertexShader: /* glsl */ `
      out vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = vec4(position.xy, 0.0, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform sampler2D uTex;
      uniform vec2 uDirection;

      in vec2 vUv;
      out vec4 fragColor;

      const float WEIGHTS[7] = float[7](0.071, 0.114, 0.153, 0.174, 0.153, 0.114, 0.071);

      void main() {
        vec4 center = texture(uTex, vUv);
        float sumAo = center.r * WEIGHTS[3];
        float sumW = WEIGHTS[3];

        for (int k = -3; k <= 3; k++) {
          if (k == 0) continue;
          vec2 suv = clamp(vUv + uDirection * float(k), vec2(0.001), vec2(0.999));
          vec4 s = texture(uTex, suv);
          float wDepth = exp(-abs(s.a - center.a) * 180.0);
          float w = WEIGHTS[k + 3] * wDepth;
          sumAo += s.r * w;
          sumW += w;
        }

        float blurred = sumAo / max(sumW, 1e-4);
        fragColor = vec4(blurred, blurred, blurred, center.a);
      }
    `,
  });
}

// =============================================================================
// 14. PHASE 2: INSTANCED CONTACT SHADOW BLOBS (Legs, Urns, Plinths, Tables)
// =============================================================================
export function createContactShadowMaterial(sharedUniforms) {
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
    blending: THREE.NormalBlending,
    uniforms: {
      uContactShadowsEnabled: sharedUniforms.uContactShadowsEnabled,
      uDebugPass: sharedUniforms.uDebugPass,
    },
    vertexShader: /* glsl */ `
      in float aOpacity;
      in float aShape;
      out vec2 vUv;
      out float vOpacity;
      out float vShape;

      void main() {
        vUv = uv;
        vOpacity = aOpacity;
        vShape = aShape;
        vec4 wp;
        #ifdef USE_INSTANCING
          wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
        #else
          wp = modelMatrix * vec4(position, 1.0);
        #endif
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform float uContactShadowsEnabled;
      uniform int uDebugPass;

      in vec2 vUv;
      in float vOpacity;
      in float vShape;
      out vec4 fragColor;

      void main() {
        if (uContactShadowsEnabled < 0.5 || uDebugPass >= 4) discard;
        vec2 p = vUv * 2.0 - 1.0;

        float dEllipse = length(p);
        float maskEllipse = pow(clamp(1.0 - smoothstep(0.05, 1.0, dEllipse), 0.0, 1.0), 1.45);

        float dBox = length(max(abs(p) - vec2(0.38), 0.0));
        float maskRect = pow(clamp(1.0 - smoothstep(0.0, 0.56, dBox), 0.0, 1.0), 1.30);

        float mask = mix(maskEllipse, maskRect, smoothstep(0.2, 0.8, vShape));
        float alpha = clamp(mask * vOpacity * uContactShadowsEnabled, 0.0, 0.92);
        if (alpha < 0.002) discard;

        fragColor = vec4(0.0, 0.0, 0.0, alpha);
      }
    `,
  });
}



/** The night behind the conservatory's old glass: a low moon, thin cloud, rain-spotted panes. Opaque: there is no outside. */
export function createNightSkyMaterial(sharedUniforms) {
  const mat = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: { uTime: sharedUniforms.uTime, uCameraPos: sharedUniforms.uCameraPos, uSkyMoonDir: { value: new THREE.Vector3(0, -1, 0) } },
    vertexShader: /* glsl */ `
      out vec3 vWorld;
      void main() { vec4 w = modelMatrix * vec4(position, 1.0); vWorld = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      in vec3 vWorld;
      uniform float uTime;
      uniform vec3 uCameraPos;
      uniform vec3 uSkyMoonDir; // the way the light travels
      out vec4 fragColor;
      float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
      float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
      float fbm(vec2 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 4; i++) { s += a * vn(p); p = p * 2.03 + 7.1; a *= 0.5; } return s; }
      void main() {
        vec3 d = normalize(vWorld - uCameraPos);
        float c = dot(d, -uSkyMoonDir);
        vec2 cl = d.xz / max(0.25, d.y + 0.35);
        float cloud = smoothstep(0.35, 0.80, fbm(cl * 1.7 + uTime * 0.004));
        vec3 col = mix(vec3(0.010, 0.017, 0.030), vec3(0.020, 0.030, 0.046), cloud);
        col += vec3(0.62, 0.76, 1.0) * (0.085 * pow(max(c, 0.0), 14.0) + 0.30 * pow(max(c, 0.0), 160.0)) * (0.55 + 0.45 * cloud);
        float disc = smoothstep(0.99925, 0.99955, c);
        col += vec3(0.80, 0.88, 1.0) * disc * 2.6 * (0.80 + 0.35 * vn(d.zy * 90.0)) * (1.0 - 0.45 * cloud);
        // Bare branches at the foot of it, out of focus.
        float tree = fbm(vec2(atan(d.z, -d.x) * 9.0, d.y * 7.0)) * 0.55 + 0.10;
        col *= smoothstep(tree - 0.10, tree + 0.12, d.y + 0.12);
        // The glass itself: grime toward the bars, streaks, and what light the dirt catches.
        vec2 g = abs(d.y) > 0.0 && vWorld.y > 5.15 ? vWorld.zx : vWorld.zy;
        float grime = fbm(g * vec2(9.0, 2.2)) * 0.55 + fbm(g * 24.0) * 0.45;
        col = col * mix(1.0, 0.42, smoothstep(0.35, 0.75, grime)) + vec3(0.62, 0.76, 1.0) * 0.010 * grime;
        fragColor = vec4(col, 1.0);
      }
    `,
  });
  mat.userData.night = true;
  return mat;
}
