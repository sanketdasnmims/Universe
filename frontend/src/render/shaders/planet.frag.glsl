uniform vec3 uSun;         // direction to the star, body axes
uniform vec3 uSunColor;
uniform vec3 uColorA, uColorB, uColorC;
uniform vec3 uTint;
uniform float uRelief, uCraters, uTurbulence, uBands, uCloudAmount, uLava;
uniform vec4 uAir;         // scattering colour, density
uniform float uAirHeight;
uniform vec4 uMurk;        // colour and thickness of the haze seen from the ground
uniform sampler2D uMap, uNight, uCloudMap, uHeightMap;
uniform vec4 uRing;        // inner, outer, opacity, style (0 Saturn, 1 thin, 2 vast)
uniform vec3 uRingColor;
const float PI = 3.14159265;

vec3 sampleMap(sampler2D map, vec3 n, float px) {
  vec2 uv = vec2(atan(n.y, n.x) / (2.0 * PI) + 0.5, asin(clamp(n.z, -1.0, 1.0)) / PI + 0.5);
  // Explicit gradients avoid the seam where longitude wraps.
  float dx = px / (2.0 * PI * max(sqrt(1.0 - n.z * n.z), 0.02)), dy = px / PI;
  return textureGrad(map, uv, vec2(dx, 0.0), vec2(0.0, dy)).rgb;
}

// --- Terrain -------------------------------------------------------------------------------
float craters(vec3 p, float freq, float px) {
  float keep = 1.0 - smoothstep(0.1, 0.35, freq * px);
  if (keep <= 0.0) return 0.0;
  p *= freq;
  ivec3 base = ivec3(floor(p - 0.5));
  float h = 0.0;
  for (int i = 0; i < 8; i++) {
    ivec3 c = base + ivec3(i & 1, (i >> 1) & 1, i >> 2);
    vec4 r = cell(c + int(uSeed) * 7);
    float size = mix(0.1, 0.46, r.w * r.w);
    float d = distance(p, vec3(c) + 0.5 + (r.xyz - 0.5) * 0.5) / size;
    if (d < 1.6) {
      float bowl = d < 1.0 ? d * d * 1.3 - 1.0 : 0.3 * (1.6 - d) / 0.6;
      h += bowl * size * smoothstep(1.6, 1.2, d);
    }
  }
  return h * keep;
}
float craterField(vec3 n, float px) {
  float h = craters(n, 7.0, px) * 0.10 + craters(n + 3.7, 19.0, px) * 0.05;
  h += craters(n + 9.1, 53.0, px) * 0.02 + craters(n + 1.3, 151.0, px) * 0.008;
  return h + craters(n + 5.9, 460.0, px) * 0.0028 + craters(n + 2.9, 1500.0, px) * 0.0009;
}
float terrain(vec3 n, float px) {
#if defined(STYLE_TEXTURED)
  vec3 albedo = sampleMap(uMap, n, px);
  float h = dot(albedo, vec3(0.3, 0.5, 0.2)) * 0.012;
  h += fbmLod(n + uSeed, 90.0, px, 9) * 0.006 * uRelief;
  return h + uCraters * (craters(n + 1.3, 151.0, px) * 0.008 + craters(n + 5.9, 460.0, px) * 0.0028 + craters(n + 2.9, 1500.0, px) * 0.0009);
#elif defined(STYLE_EARTH)
  return sampleMap(uHeightMap, n, px).r * 0.012 + fbmLod(n, 160.0, px, 8) * 0.0022;
#else
  vec3 q = n + uSeed * 1.7;
  vec3 warp = noise4(q * 2.1).yzw - 0.5;
  float h = fbmLod(q + warp * 0.35, 1.7, px, 12);
  h = h * 0.09 + pow(1.0 - abs(fbmLod(q + warp * 0.2, 4.3, px, 9) * 2.0 - 1.0), 3.0) * 0.022;
  return h * uRelief + craterField(n, px) * uCraters;
#endif
}
vec3 bumped(vec3 n, float h, float px, float strength) {
  // Seen from just above the ground, map-scale relief would swamp the real horizon.
  strength *= mix(0.03, 1.0, smoothstep(0.01, 0.4, length(uCenter) - 1.0));
  float e = max(px * 1.5, 2e-6);
  vec3 t = normalize(cross(n, abs(n.z) < 0.9 ? vec3(0, 0, 1) : vec3(1, 0, 0)));
  vec3 b = cross(n, t);
  float hx = terrain(normalize(n + t * e), px) - h, hy = terrain(normalize(n + b * e), px) - h;
  vec2 slope = vec2(hx, hy) / e * strength;
  slope /= max(1.0, length(slope) / 1.3);
  return normalize(n - t * slope.x - b * slope.y);
}

// --- Banded and cloud-covered worlds ---------------------------------------------------------
vec3 gasColor(vec3 n, float px) {
  float spin = uTime * 0.004 * (noise(vec3(n.z * 9.0, uSeed, 1.0)) - 0.5);
  mat2 m = mat2(cos(spin), -sin(spin), sin(spin), cos(spin));
  vec3 p = vec3(m * n.xy, n.z) + uSeed;
  vec3 q = p * vec3(1.0, 1.0, 2.2);
  vec3 w1 = noise4(q * 5.0).xyz - 0.5;
  vec3 w2 = noise4(q * 13.0 + w1 * 3.0).xyz - 0.5;
  float detail = fbmLod(q + w1 * 0.12 + w2 * 0.07, 24.0, px, 8) - 0.5;
  float lat = n.z + uTurbulence * (w1.x * 0.05 + w2.x * 0.03 + detail * 0.05);
  float band = noise(vec3(lat * uBands, uSeed, 0.3)) * 0.65 + noise(vec3(lat * uBands * 3.7, uSeed, 5.3)) * 0.35;
  float fine = noise(vec3(lat * uBands * 17.0, uSeed, 9.0)) - 0.5;
  vec3 c = mix(uColorB, uColorA, smoothstep(0.25, 0.6, band));
  c = mix(c, uColorC, smoothstep(0.58, 0.85, band + detail * uTurbulence));
  c *= 1.0 + fine * 0.12 + detail * uTurbulence * 0.9;
  // One great oval storm per world.
  vec3 s = normalize(vec3(cos(uSeed * 2.0), sin(uSeed * 2.0), -0.36));
  vec3 sp = vec3(m * n.xy, n.z) - s;
  float r = length(sp * vec3(1.0, 1.0, 2.0)) / 0.16;
  float swirl = noise(vec3(r * 7.0 + atan(sp.z * 2.0, dot(sp, vec3(-s.y, s.x, 0.0))) * 1.2, uSeed, 2.0));
  c = mix(c, mix(uColorC, uColorB, swirl), smoothstep(1.0, 0.6, r) * min(uTurbulence * 1.6, 0.8));
  return max(c, 0.0);
}
vec3 cloudyColor(vec3 n, float px) {
  float a = uTime * 0.003;
  vec3 p = vec3(mat2(cos(a), -sin(a), sin(a), cos(a)) * n.xy, n.z) * vec3(1.0, 1.0, 2.0) + uSeed;
  p.x += abs(n.z) * 0.9;
  vec3 w = noise4(p * 2.2).xyz - 0.5;
  vec3 w2 = noise4(p * 6.0 + w * 2.0).xyz - 0.5;
  float f = fbmLod(p + w * 0.5 + w2 * 0.16, 3.0, px, 11);
  vec3 c = mix(uColorB, uColorA, smoothstep(0.32, 0.55, f));
  return mix(c, uColorC, smoothstep(0.52, 0.72, f)) * (0.9 + 0.2 * w2.x);
}

// --- Clouds over a visible surface -------------------------------------------------------------
float cloudCover(vec3 n, float px) {
#if defined(STYLE_EARTH)
  float a = uTime * 0.0006;
  n.xy = mat2(cos(a), -sin(a), sin(a), cos(a)) * n.xy;
  vec3 w = noise4(n * 60.0).xyz - 0.5;
  float base = sampleMap(uCloudMap, normalize(n + w * 0.004), max(px, 0.0012)).r;
  float d = fbmLod(n + w * 0.006, 110.0, px, 9);
  float wisps = fbmLod(n * vec3(1.0, 1.0, 1.6) + w * 0.01, 900.0, px, 7);
  float body = base * 1.3 + ((d - 0.5) * 2.6 + (wisps - 0.5) * 1.3) * smoothstep(0.1, 0.45, base);
  return smoothstep(0.08, 0.95, body);
#elif defined(HAS_CLOUDS)
  float a = uTime * 0.0015;
  n.xy = mat2(cos(a), -sin(a), sin(a), cos(a)) * n.xy;
  vec3 p = n * vec3(1.0, 1.0, 1.8) + uSeed * 3.1;
  vec3 w = noise4(p * 2.6).xyz - 0.5;
  vec3 w2 = noise4(p * 7.0 + w * 2.0).xyz - 0.5;
  return smoothstep(0.62, 0.88, fbmLod(p + w * 0.55 + w2 * 0.12, 3.4, px, 11) + (uCloudAmount - 0.5) * 0.35 + 0.14);
#else
  return 0.0;
#endif
}

// --- Rings -------------------------------------------------------------------------------------
float ringDensity(float r) {
#ifdef HAS_RINGS
  float inner = uRing.x, outer = uRing.y;
  if (r < inner || r > outer) return 0.0;
  float x = (r - inner) / (outer - inner);
  float grain = noise(vec3(r * 34.0, uSeed, 0.5)) * 0.4 + noise(vec3(r * 120.0, uSeed, 1.5)) * 0.35 + noise(vec3(r * 390.0, uSeed, 2.5)) * 0.25;
  float d;
  if (uRing.w < 0.5) {
    d = r < 1.53 ? mix(0.08, 0.24, (r - 1.24) / 0.29) : r < 1.95 ? 0.95 : r < 2.03 ? 0.07 : 0.68;
    d *= 1.0 - 0.95 * smoothstep(0.004, 0.002, abs(r - 2.214));
    d *= 0.55 + 0.8 * grain;
  } else if (uRing.w < 1.5) {
    d = 0.05 + pow(grain, 7.0) * 14.0 + smoothstep(0.012, 0.004, abs(x - 0.94)) * 0.9;
  } else {
    d = smoothstep(0.18, 0.75, grain + 0.35 * noise(vec3(r * 7.0, uSeed, 4.0))) * (1.0 - 0.6 * x);
    d *= 1.0 - smoothstep(0.03, 0.01, abs(x - 0.62));
  }
  return clamp(d, 0.0, 1.0) * uRing.z * smoothstep(0.0, 0.01, x) * smoothstep(1.0, 0.99, x);
#else
  return 0.0;
#endif
}
float ringShadow(vec3 p) {
#ifdef HAS_RINGS
  if (p.z * uSun.z >= 0.0) return 1.0;
  float t = -p.z / uSun.z;
  return 1.0 - 0.85 * ringDensity(length(p.xy + uSun.xy * t));
#else
  return 1.0;
#endif
}
float planetShadow(vec3 p) {
  float b = dot(p, uSun);
  if (b > 0.0) return 1.0;
  return smoothstep(0.985, 1.012, length(p - b * uSun));
}

// --- Atmosphere: single scattering, with sunlight absorbed along a Chapman path -------------------
float chapman(float X, float h, float c) {
  float k = sqrt(X + h);
  if (c >= 0.0) return k / (k * c + 1.0) * exp(-h);
  float x0 = sqrt(max(1.0 - c * c, 0.0)) * (X + h);
  return 2.0 * sqrt(x0) * exp(min(X - x0, 40.0)) - k / (1.0 - k * c) * exp(-h);
}
#ifdef HAS_AIR
vec3 sunThroughAir(vec3 p, vec3 beta, float H) {
  float r = length(p);
  return exp(-beta * H * min(chapman(1.0 / H, max(r - 1.0, 0.0) / H, dot(p, uSun) / r), 1e4));
}
void addAir(Ray ray, float tSurface, float jitter, inout vec3 color, inout float alpha) {
  float top = 1.0 + uAirHeight;
  vec2 seg = hitSphere(ray.o, ray.d, top);
  float t0 = max(seg.x, ray.start), t1 = min(seg.y, tSurface);
  if (t1 <= t0) return;
  float H = uAirHeight * 0.105;
  vec3 rayleigh = uAir.rgb * uAir.w * 0.26 / H;
  float mie = 0.018 * uAir.w / H;
  vec3 extinction = rayleigh + mie * 1.1;
  // Ozone absorbs orange and green; without it, twilight skies turn yellow-green.
  if (uAir.b > uAir.r) extinction += vec3(0.045, 0.12, 0.0) * uAir.w * 0.26 / H;
  float mu = dot(ray.d, uSun);
  float phaseR = 0.0597 * (1.0 + mu * mu);
  float g = 0.78, phaseM = 0.0796 * (1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * mu, 1.5);
  vec3 depth = vec3(0.0), light = vec3(0.0);
  float prev = t0;
  // Steps bunch towards the camera when it is inside the air, where density changes fastest.
  float power = ray.start > seg.x ? 2.2 : 1.0;
  for (int i = 0; i < AIR_STEPS; i++) {
    float next = t0 + (t1 - t0) * pow((float(i) + 1.0) / float(AIR_STEPS), power);
    float dt = next - prev;
    vec3 p = ray.o + ray.d * mix(prev, next, 0.3 + 0.4 * jitter);
    prev = next;
    float rho = exp(-max(length(p) - 1.0, 0.0) / H) * dt;
    depth += extinction * rho;
    vec3 sun = sunThroughAir(p, extinction, H);
    light += rho * exp(-depth) * (sun * (rayleigh * phaseR + mie * phaseM) + sun * rayleigh * 0.018) * planetShadow(p * 1.0005);
  }
  vec3 through = exp(-depth);
  color = color * through + light * uSunColor * 6.0;
  float veil = 1.0 - dot(through, vec3(0.333));
  alpha = alpha + (1.0 - alpha) * clamp(veil + dot(light, vec3(1.6)) * dot(uSunColor, vec3(0.333)), 0.0, 1.0);
}
#endif

void main() {
  Ray ray = bodyRay();
  float jitter = hash12(gl_FragCoord.xy + fract(uTime) * 61.0);
  vec2 hit = hitSphere(ray.o, ray.d, 1.0);
  bool solid = hit.y > ray.start && hit.x < 1e8 && hit.x > ray.start;
  vec3 color = vec3(0.0);
  float alpha = 0.0, tSurface = 1e9;

  if (solid) {
    tSurface = hit.x;
    vec3 n = normalize(ray.o + ray.d * hit.x);
    float dist = hit.x - ray.start;
    float px = max(dist * uPixel / max(-dot(n, ray.d), uInside ? 0.012 : 0.2), 3e-7);
    vec3 normal = n, albedo, glow = vec3(0.0);
    float gloss = 0.0;

#if defined(STYLE_GAS)
    albedo = gasColor(n, px);
#elif defined(STYLE_GAS_TEXTURED)
    vec3 w = noise4(n * vec3(26.0, 26.0, 60.0)).xyz - 0.5;
    vec3 w2 = noise4(n * vec3(70.0, 70.0, 150.0) + w * 3.0 + uTime * 0.01).xyz - 0.5;
    float close = smoothstep(0.004, 0.0008, px);
    albedo = sampleMap(uMap, normalize(n + (w * 0.006 + w2 * 0.004) * close), px) * uTint;
    albedo *= 1.0 + close * 0.5 * (fbmLod(n * vec3(1.0, 1.0, 2.5) + w * 0.02 + w2 * 0.01, 90.0, px, 7) - 0.5);
    albedo = pow(albedo, vec3(1.18, 1.3, 1.42)) * 1.12;
#elif defined(STYLE_CLOUDY)
    albedo = cloudyColor(n, px);
#else
    float h = terrain(n, px);
  #if defined(STYLE_TEXTURED)
    normal = bumped(n, h, px, 1.0);
    vec3 t = sampleMap(uMap, n, px);
    float fine = fbmLod(n + 4.0, 260.0, px, 8);
    albedo = t * uTint * (0.72 + 0.56 * fine);
  #elif defined(STYLE_EARTH)
    normal = bumped(n, h, px, 0.9);
    albedo = sampleMap(uMap, n, px);
    float sea = smoothstep(0.012, 0.0, albedo.r - albedo.b * 0.55) * step(sampleMap(uHeightMap, n, px).r, 0.02);
    albedo = mix(albedo * (0.6 + 0.8 * fbmLod(n, 420.0, px, 8)) * 1.35, vec3(0.006, 0.022, 0.05) + albedo * 0.35, sea);
    gloss = sea;
    float dark = smoothstep(0.08, -0.12, dot(n, uSun));
    float city = sampleMap(uNight, n, px).r;
    glow = vec3(1.0, 0.58, 0.24) * city * city * dark * 5.0 * (0.5 + noise(n * 1400.0));
  #elif defined(STYLE_LAVA)
    normal = bumped(n, h, px, 1.0);
    vec3 q = n + uSeed;
    vec3 w = noise4(q * 3.0).xyz - 0.5;
    float crack = 1.0 - abs(fbmLod(q + w * 0.25, 5.0, px, 9) * 2.0 - 1.0);
    float pool = smoothstep(0.4, 0.28, fbmLod(q + w * 0.4, 1.8, px, 7));
    float heat = clamp(pow(crack, 22.0) * 1.1 + pool * (0.35 + 0.65 * noise(q * 30.0 + uTime * 0.05)), 0.0, 1.0);
    albedo = mix(uColorA, uColorB, noise(q * 14.0));
    glow = mix(vec3(0.9, 0.05, 0.0), uColorC * vec3(1.0, 1.15, 1.2), heat) * heat * heat * 1.7 * max(uLava, 0.6);
  #else
    float lift = h / (0.111 * uRelief);
    #if defined(STYLE_OCEAN)
    float shore = 0.56;
    float land = smoothstep(shore, shore + 0.012, lift);
    normal = land > 0.0 ? normalize(mix(n, bumped(n, h, px, 0.7), land)) : n;
    vec3 ground = mix(uColorB * 0.65, uColorB * 1.15, fbmLod(n + 2.0, 24.0, px, 8));
    ground = mix(ground, vec3(0.16, 0.19, 0.1), smoothstep(0.75, 0.2, abs(n.z)) * smoothstep(0.68, 0.58, lift) * 0.7);
    ground = mix(ground, uColorC, smoothstep(0.74, 0.86, lift + abs(n.z) * 0.22));
    vec3 water = mix(uColorA * 0.35, uColorA * 1.6, smoothstep(shore - 0.12, shore, lift));
    albedo = mix(water, ground, land);
    float ice = smoothstep(0.86, 0.93, abs(n.z) + (fbmLod(n, 9.0, px, 6) - 0.5) * 0.25);
    albedo = mix(albedo, vec3(0.8, 0.86, 0.9), ice);
    gloss = (1.0 - land) * (1.0 - ice);
    #else
    normal = bumped(n, h, px, 1.0);
    float grit = fbmLod(n + 2.0, 30.0, px, 10);
    albedo = mix(uColorB, uColorA, smoothstep(0.35, 0.62, lift + (grit - 0.5) * 0.35));
    albedo = mix(albedo, uColorC, smoothstep(0.62, 0.82, lift + (grit - 0.5) * 0.4)) * (0.65 + 0.7 * grit);
      #if defined(STYLE_ICE)
    vec3 w = noise4(n * 4.0 + uSeed).xyz - 0.5;
    float crack = pow(1.0 - abs(fbmLod(n + w * 0.15 + uSeed, 6.0, px, 8) * 2.0 - 1.0), 18.0);
    albedo = mix(albedo, uColorB * 0.7, crack * 0.75);
    gloss = 0.12;
      #endif
    #endif
  #endif
#endif

    float facing = dot(n, uSun);
    float light = max(dot(normal, uSun), 0.0) * smoothstep(-0.03, 0.06, facing);
#if defined(STYLE_GAS) || defined(STYLE_GAS_TEXTURED) || defined(STYLE_CLOUDY)
    light = pow(smoothstep(-0.1, 1.0, facing), 1.5) * mix(1.0, pow(max(-dot(n, ray.d), 0.0), 0.35), 0.6);
#elif !defined(HAS_AIR)
    // Dusty airless ground reflects back towards the Sun, which flattens the disc as on our Moon.
    light = mix(light, light / max(light + max(-dot(normal, ray.d), 0.0), 0.05) * 1.3, 0.6);
#endif
    light *= ringShadow(n);
    float cover = cloudCover(normalize(n + uSun * 0.0025), px);
    vec3 sun = uSunColor;
#ifdef HAS_AIR
    float H = uAirHeight * 0.105;
    sun *= sunThroughAir(n, (uAir.rgb * 0.26 + 0.02) * uAir.w / H, H);
#endif
    color = albedo * sun * light * (1.0 - 0.75 * cover) + albedo * uSunColor * 0.0006;
#ifdef HAS_AIR
    color += albedo * uAir.rgb * uSunColor * 0.05 * smoothstep(-0.1, 0.5, facing);
#endif
    if (gloss > 0.0) {
      vec3 wave = (noise4(n * 900.0 + uTime * 0.2).xyz - 0.5) * 0.05 * smoothstep(0.002, 0.0002, px);
      vec3 hv = normalize(uSun - ray.d);
      float nh = max(dot(normalize(n + wave), hv), 0.0);
      float fresnel = 0.02 + 0.98 * pow(1.0 - max(dot(hv, -ray.d), 0.0), 5.0);
      color += sun * gloss * (1.0 - cover) * smoothstep(0.0, 0.1, facing) * (pow(nh, 260.0) * 2.6 + pow(nh, 36.0) * 0.4) * (0.12 + fresnel);
    }
    color += glow * (1.0 - 0.8 * cover);
    color *= mix(0.5, 1.0, smoothstep(0.004, 0.08, length(uCenter) - 1.0));
    alpha = 1.0;
  }

#ifdef HAS_CLOUDS
  {
    vec2 shell = hitSphere(ray.o, ray.d, 1.0014);
    float tc = shell.x > ray.start ? shell.x : shell.y;
    if (shell.x < 1e8 && tc > ray.start && (tc < tSurface)) {
      vec3 cn = normalize(ray.o + ray.d * tc);
      float px = max((tc - ray.start) * uPixel, 1e-6);
      float cover = cloudCover(cn, px);
      float thick = cloudCover(normalize(cn + uSun * 0.0035), px);
      float facing = dot(cn, uSun);
      float H = uAirHeight * 0.105;
      vec3 sun = uSunColor;
  #ifdef HAS_AIR
      sun *= sunThroughAir(cn * 1.0014, (uAir.rgb * 0.26 + 0.02) * uAir.w / H, H);
  #endif
      vec3 c = sun * smoothstep(-0.05, 0.75, facing) * (0.95 - 0.55 * thick * smoothstep(1.0, 0.0, facing) - 0.25 * thick) + uSunColor * 0.0008;
      // Fade clouds the camera is passing through.
      float a = cover * smoothstep(0.0, 0.0012, tc - ray.start);
      color = mix(color, c, a);
      alpha = alpha + (1.0 - alpha) * a;
    }
  }
#endif

#ifdef HAS_AIR
  addAir(ray, tSurface, jitter, color, alpha);
#endif

#ifdef HAS_RINGS
  if (abs(ray.d.z) > 1e-6) {
    float t = -ray.o.z / ray.d.z;
    if (t > ray.start && t < tSurface) {
      vec3 p = ray.o + ray.d * t;
      float r = length(p.xy);
      float d = ringDensity(r);
      if (d > 0.0) {
        bool lit = uSun.z * ray.d.z < 0.0;
        float forward = pow(max(dot(ray.d, uSun), 0.0), 6.0);
        float shine = lit ? 0.85 + 0.5 * d : mix(0.55, 0.1, d);
        shine = (shine + forward * (1.0 - d) * 1.5) * mix(0.35, 1.0, sqrt(abs(uSun.z)));
        vec3 tone = uRingColor * (0.82 + 0.36 * noise(vec3(r * 21.0, uSeed, 8.0)));
        vec3 c = tone * uSunColor * shine * planetShadow(p) + tone * 0.001;
        float a = 1.0 - pow(1.0 - min(d, 0.995), 1.0 / max(abs(ray.d.z), 0.12) * 0.6 + 0.4);
        // Rings beyond the limb were hidden by the t < tSurface test, so this layer is always in front.
        color = mix(color, c, a);
        alpha = alpha + (1.0 - alpha) * a;
      }
    }
  }
#endif
#ifdef HAS_AIR
  // Standing on the ground, dust and haze hide the sky: thickest along the horizon.
  float sunk = smoothstep(0.03, 0.0005, length(uCenter) - 1.0) * uMurk.w;
  if (sunk > 0.0) {
    float up = max(dot(ray.d, normalize(ray.o)), 0.0);
    float veil = 1.0 - exp(-sunk * 0.5 / (up + 0.09));
    veil = mix(veil, 1.0, smoothstep(0.7, 1.0, uMurk.w) * smoothstep(0.004, 0.0005, length(uCenter) - 1.0));
    vec3 tone = uSunColor / 1.75 * mix(vec3(1.0), uMurk.rgb, min(uMurk.w * 0.8, 0.7));
    float toward = pow(max(dot(ray.d, uSun), 0.0), 8.0);
    vec3 drift = uMurk.rgb * tone * (0.62 + 0.9 * toward) * (0.8 + 0.4 * noise(ray.d * 3.0 + uSeed)) * mix(1.0, 0.72, up);
    color = mix(color, drift, veil);
    alpha = alpha + (1.0 - alpha) * veil;
  }
#endif
  outColor = vec4(color, alpha) * uFade;
}
