uniform vec3 uColorA, uColorB, uColorC;
uniform float uDust;

// Returns gas density; writes the ionisation mix and dust.
float gas(vec3 p, out float mixAB, out float dust) {
  float r = length(p);
  vec3 q = p + uSeed * 3.7;
  dust = 0.0;
#if defined(NEB_SHELL)
  // A barrel-shaped shell thrown off by a dying star, threaded with knots.
  vec3 s = p * vec3(1.0, 1.18, 0.8);
  vec3 w = noise4(q * 3.0).xyz - 0.5;
  float rr = length(s + w * 0.13);
  float ring = exp(-pow((rr - 0.52) / 0.1, 2.0)) * (1.0 - 0.72 * pow(abs(p.z) / max(r, 0.01), 3.0));
  float halo = exp(-pow((rr - 0.78) / 0.09, 2.0)) * 0.22;
  float strands = ridged(vec3(p / max(r, 0.05)) * 7.0 + w * 1.5 + r * 2.0 + uSeed, 5);
  mixAB = smoothstep(0.58, 0.36, rr);
  return (ring * (0.35 + 1.1 * strands * strands) + halo * strands + exp(-rr * rr * 14.0) * 0.08) * smoothstep(1.0, 0.8, r) * 1.15;
#elif defined(NEB_REMNANT)
  // Synchrotron haze inside a cage of filaments.
  vec3 s = p * vec3(1.0, 1.3, 1.2);
  float rr = length(s);
  vec3 w = noise4(q * 2.6).xyz - 0.5;
  vec3 w2 = noise4(q * 6.0 + w * 2.0).xyz - 0.5;
  float web = pow(ridged(q * 3.4 + w * 1.7 + w2 * 0.6, 5) * 1.1, 5.0);
  float cage = smoothstep(0.18, 0.62, rr) * smoothstep(0.92, 0.66, rr + w.x * 0.22);
  float haze = exp(-rr * rr * 7.0) * (0.35 + 0.9 * noise(q * 5.0 + w));
  mixAB = haze / (haze + web * cage * 2.0 + 0.001);
  return (web * cage * 5.0 + haze * 0.42) * smoothstep(1.0, 0.82, r);
#else
  vec3 w = noise4(q * 1.5).xyz - 0.5;
  vec3 w2 = noise4(q * 4.2 + w * 2.0).xyz - 0.5;
  vec3 w3 = noise4(q * 11.0 + w2 * 2.0).xyz - 0.5;
  float n = fbm(q * 2.6 + w * 1.5 + w2 * 0.6 + w3 * 0.25, 6);
  float shape = smoothstep(1.0, 0.25, r + w.y * 0.5);
  #if defined(NEB_PILLARS)
  float columns = 0.0;
  for (int i = 0; i < 4; i++) {
    float fi = float(i);
    vec2 c = vec2(cos(fi * 2.1 + 0.4), sin(fi * 2.1 + 0.4)) * (0.36 - 0.04 * fi);
    float top = 0.5 - 0.21 * fi;
    vec3 lean = p + w * 0.2 + w2 * 0.1 + w3 * 0.045;
    float width = 0.05 + 0.05 * (top - lean.z) + 0.05 * n;
    float d = length((lean.xy - c - vec2(0.05, 0.02) * lean.z) * vec2(1.0, 0.8)) / width;
    columns = max(columns, smoothstep(1.3, 0.6, d) * smoothstep(top + 0.05, top - 0.03, lean.z));
  }
  dust = columns * (0.75 + 0.5 * n) * 24.0;
  mixAB = smoothstep(0.2, 0.75, r + w.x * 0.4);
  return shape * smoothstep(0.36, 0.7, n) * 0.55 + columns * 0.03;
  #else
  float ridge = ridged(q * 2.6 + w * 1.4 + w2 * 0.5 + w3 * 0.2, 6);
  float cavity = smoothstep(0.1, 0.42, length(p - vec3(0.08, -0.05, 0.02)) + (n - 0.5) * 0.5);
  dust = smoothstep(0.5, 0.68, fbm(q * 3.1 + w2 * 1.2 + w3 * 0.3 + 9.0, 6) + 0.1 * r) * smoothstep(1.05, 0.5, r) * 11.0;
  mixAB = smoothstep(0.68, 0.18, r + w.x * 0.7 + w2.y * 0.25);
  return shape * (pow(smoothstep(0.38, 0.8, n), 1.7) * 1.7 + pow(ridge * 1.08, 7.0) * 2.6) * mix(0.35, 1.0, cavity);
  #endif
#endif
}

void main() {
  Ray ray = bodyRay();
  vec2 seg = hitSphere(ray.o, ray.d, 1.0);
  float t0 = max(seg.x, ray.start), t1 = seg.y;
  if (t1 <= t0) { outColor = vec4(0.0); return; }
  float dt = (t1 - t0) / float(NEBULA_STEPS);
  float j = hash12(gl_FragCoord.xy + fract(uTime) * 61.0);
  vec3 color = vec3(0.0);
  float through = 1.0;
  for (int i = 0; i < NEBULA_STEPS; i++) {
    vec3 p = ray.o + ray.d * (t0 + dt * (float(i) + j));
    float m, dust;
    float d = gas(p, m, dust);
    if (d + dust > 0.002) {
      float r = length(p);
      vec3 tone = mix(uColorA, uColorB, m);
      tone *= tone * 0.6 + 0.4;
      tone = mix(tone, uColorC, smoothstep(0.9, 2.6, d) * 0.6);
      float lit = 1.0 / (0.35 + r * r * 3.2);
      vec3 emit = tone * d * (0.55 + lit);
      // Dust edges facing the hot stars glow where the light strips them.
      if (dust > 0.0) {
        float mm, ahead;
        gas(p + normalize(vec3(0.1, 0.05, 0.75) - p) * 0.05, mm, ahead);
        emit += uColorC * max(dust - ahead, 0.0) * 0.085 * lit * (0.4 + r);
      }
      float fog = (d * 0.35 + dust * uDust) * dt;
      color += through * emit * dt * 1.7;
      through *= exp(-fog * 2.2);
      if (through < 0.02) break;
    }
  }
#ifdef CLUSTER
  // The young stars that light the cloud.
  for (int i = 0; i < 26; i++) {
    vec4 s = cell(ivec3(i, int(uSeed) + 11, 3));
    vec3 at = (s.xyz - 0.5) * (i < 6 ? 0.16 : 1.1);
    vec3 to = at - ray.o;
    float along = dot(to, ray.d);
    if (along < ray.start) continue;
    float miss = length(to - ray.d * along), wide = max(0.0011, (along - ray.start) * uPixel * 0.7);
    float power = (i < 6 ? 1.0 : 0.35) * s.w * s.w;
    color += mix(vec3(0.6, 0.75, 1.0), vec3(1.0, 0.85, 0.7), step(0.8, s.x)) * power * (6.0 * exp(-pow(miss / wide, 2.0)) + 0.00005 / (miss * miss + 0.00012)) * (0.06 + 0.94 * through);
  }
#endif
#ifdef CORE_STAR
  float b = dot(ray.o, ray.d);
  float glint = length(ray.o - b * ray.d);
  if (b < -ray.start) color += vec3(0.75, 0.88, 1.0) * (0.000022 / (glint * glint + 0.000012)) * through;
#endif
  outColor = vec4(color, 1.0 - through) * uFade;
}
