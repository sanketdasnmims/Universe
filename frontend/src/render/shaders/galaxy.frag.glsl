uniform vec3 uCore, uDiskColor;
uniform vec4 uShape;   // arms, pitch, bulge, bar
uniform float uDust;

void main() {
  Ray ray = bodyRay();
  float j = hash12(gl_FragCoord.xy + fract(uTime) * 61.0);
  vec2 seg = hitSphere(ray.o, ray.d, 1.08);
  float t0 = max(seg.x, ray.start), t1 = seg.y;
  if (t1 <= t0) { outColor = vec4(0.0); return; }
  // Eyes and cameras adapt: a galaxy that glows from outside is a faint haze from within.
  float glow = mix(0.035, 1.0, smoothstep(0.35, 1.25, length(uCenter)));
  vec3 color = vec3(0.0);
  vec3 through = vec3(1.0);

  // Bulge and halo, integrated separately: smooth, so a few samples do.
  float b = dot(ray.o, ray.d);
  vec3 near = ray.o - b * ray.d;
#ifdef ELLIPTICAL
  near.z *= 1.25;
#endif
  // From inside the core every ray passes the centre, so soften the peak the camera is sitting in.
  float inside = 1.0 - smoothstep(0.0, 0.5, length(uCenter));
  float rim = length(vec2(length(near), 0.42 * inside));
  float ahead = smoothstep(-0.12, 0.12, -b - ray.start);
  float size = 0.045 + 0.035 * uShape.z;
  float bulge = uShape.z * (0.5 * exp(-rim / size) + 0.055 * exp(-rim / (size * 3.6))) * ahead * 1.35 * smoothstep(1.06, 0.45, rim);
#ifdef ELLIPTICAL
  bulge = uShape.z * 0.5 * exp(-5.6 * pow(rim * 1.05, 0.36)) * 11.0 * ahead * smoothstep(1.05, 0.5, rim);
  color = mix(uDiskColor, uCore, exp(-rim * 3.0)) * bulge;
  outColor = vec4(color * glow, clamp(bulge * 0.7, 0.0, 0.85) * glow) * uFade;
  return;
#endif

  // The disk is thin: march only through a slab around its plane.
  float slab = 0.055;
  if (abs(ray.d.z) > 1e-4) {
    float a = (-slab - ray.o.z) / ray.d.z, c = (slab - ray.o.z) / ray.d.z;
    t0 = max(t0, min(a, c)); t1 = min(t1, max(a, c));
  } else if (abs(ray.o.z) > slab) t1 = t0;
  float mid = abs(ray.d.z) > 1e-4 ? clamp(-ray.o.z / ray.d.z, t0, t1) : 0.5 * (t0 + t1);

  if (t1 > t0) {
    float dt = (t1 - t0) / float(GALAXY_STEPS);
    bool bulgeAdded = false;
    for (int i = 0; i < GALAXY_STEPS; i++) {
      float t = t0 + dt * (float(i) + j);
      vec3 p = ray.o + ray.d * t;
      if (!bulgeAdded && t > -b) { color += uCore * vec3(1.0, 0.9, 0.76) * bulge * through; bulgeAdded = true; }
      float r = length(p.xy);
      if (r > 1.06) continue;
      vec3 q = vec3(p.xy, p.z * 2.0) + uSeed * 2.3;
      vec3 w = noise4(q * 3.0).xyz - 0.5;
      vec3 w2 = noise4(q * 9.0 + w).xyz - 0.5;
      vec3 w3 = noise4(q * 31.0 + w2 * 2.0).xyz - 0.5;
      float clump = fbm(q * 17.0 + w2 * 1.4 + w3 * 0.8, 5);
      float theta = atan(p.y, p.x);
      float start = max(uShape.w, 0.04);
      float phase = uShape.x * (theta - log(max(r, start) / start) / max(uShape.y, 0.05)) + (w.x * 3.4 + w2.x * 2.0 + w3.x * 0.9) * min(1.0, r * 4.0);
      float arm = 0.0, lane = 0.0;
      if (uShape.x > 0.5) {
        arm = pow(0.5 + 0.5 * cos(phase), 1.7);
        arm += 0.35 * pow(0.5 + 0.5 * cos(phase * 2.0 + 1.9 + w.y * 3.0), 3.0);
        lane = pow(0.5 + 0.5 * cos(phase + 0.9), 9.0) + 0.55 * pow(0.5 + 0.5 * cos(phase * 2.0 + 3.4 + w.y * 4.0), 11.0);
        float begin = smoothstep(start * 0.55, start * 1.15, r);
        arm *= begin; lane *= begin;
      }
      float falloff = exp(-r * 3.4) * smoothstep(1.02 + w.x * 0.3, 0.55, r);
      float bar = 0.0;
      if (uShape.w > 0.0) {
        float dx = dot(p.xy, vec2(1.0, 0.0)), dy = p.y;
        bar = exp(-pow(abs(dx) / uShape.w, 3.0) - pow(dy / (uShape.w * 0.24), 2.0)) * 0.8;
      }
      float smoothDisk = falloff * 0.8, stars = falloff * arm * (0.15 + 5.0 * clump * clump * clump) * 2.5;
#if defined(RINGED)
      float ringPos = exp(-pow((r - 0.8 - w.x * 0.06) / 0.055, 2.0)) + 0.35 * exp(-pow((r - 0.2) / 0.035, 2.0));
      stars = ringPos * (0.25 + 2.6 * clump * clump) * 0.9 + arm * 0.05 * smoothstep(0.85, 0.3, r) * smoothstep(0.15, 0.3, r) * clump;
      smoothDisk = 0.07 * smoothstep(0.9, 0.2, r); lane = 0.0; arm = 0.3 * arm + ringPos * 0.5;
#elif defined(LENTICULAR)
      stars = 0.0; smoothDisk = falloff * 0.8;
      lane = exp(-pow((r - 0.7) / 0.1, 2.0)) * 2.4;
#elif defined(IRREGULAR)
      float patches = smoothstep(0.42, 0.75, fbm(q * 3.6 + w * 1.4, 4));
      stars = falloff * (arm * 0.5 + patches * 1.5) * (0.12 + 4.0 * clump * clump * clump) * 1.3;
      lane *= patches;
#endif
      float height = 0.0075 + 0.011 * exp(-r * 5.0) + 0.004 * r;
      float z = p.z + (w.z * 0.01) * r;
      float layer = 1.0 / pow(cosh(clamp(z / height, -9.0, 9.0)), 2.0);
      float dustLayer = exp(-pow(z / (height * 0.42), 2.0));
      float filaments = smoothstep(0.44, 0.66, clump * 0.5 + 0.5 * fbm(q * vec3(34.0, 34.0, 20.0) + w2 * 3.0 + w3, 4) + 0.08 * lane);
#if defined(LENTICULAR)
      filaments = mix(filaments, 1.0, 0.75) * smoothstep(0.35, 0.6, r);
#endif
      float soot = uDust * dustLayer * (lane * 1.7 + arm * 0.5 + 0.1) * filaments * smoothstep(1.0, 0.5, r) * smoothstep(0.03, 0.12, r) * 330.0;
      vec3 tone = mix(uDiskColor, uCore * vec3(1.0, 0.86, 0.68), exp(-r * 2.6));
      vec3 young = mix(uDiskColor, vec3(0.8, 0.87, 1.0), 0.12) * vec3(0.8, 0.95, 1.18);
      vec3 emit = tone * (smoothDisk + bar) * 0.9 + young * stars;
      // Star-forming regions glow pink with hydrogen.
      float hii = smoothstep(0.66, 0.84, noise(q * 105.0 + w3 * 3.0)) * smoothstep(0.4, 0.9, arm) * clump;
      emit += vec3(1.0, 0.22, 0.34) * hii * falloff * 11.0;
      color += through * emit * layer * dt * 30.0;
      // Dust takes blue light first, which is why its lanes look brown.
      through *= exp(-soot * dt * vec3(0.8, 1.2, 1.7) - layer * (smoothDisk + stars) * dt * 4.0);
    }
    if (!bulgeAdded) color += uCore * bulge * through;

    // The brightest individual stars and clusters, where the ray meets the plane.
    vec3 c = ray.o + ray.d * mid;
    float r = length(c.xy), px = (mid - ray.start) * uPixel;
    if (r < 1.0 && glow > 0.5) for (int k = 0; k < 3; k++) {
      float freq = 130.0 * pow(2.6, float(k));
      vec2 g = c.xy * freq;
      vec4 s = cell(ivec3(floor(g), 7 + k * 5 + int(uSeed)));
      float wide = max(0.09, px * freq * 0.75);
      float point = exp(-pow(length(fract(g) - 0.5 - (s.xy - 0.5) * 0.6) / wide, 2.0)) * pow(s.z, 7.0) * min(1.0, 0.012 / (wide * wide));
      color += mix(vec3(0.65, 0.78, 1.0), vec3(1.0, 0.8, 0.6), step(0.7, s.w)) * point * exp(-r * 2.4) * smoothstep(1.0, 0.7, r) * (0.4 + dot(color, vec3(1.2))) * 6.0 * smoothstep(0.55, 0.3, px * freq);
    }
  } else color += uCore * bulge;
  outColor = glow * vec4(color, clamp((1.0 - through.g) + dot(color, vec3(0.25)), 0.0, 1.0)) * uFade;
}
