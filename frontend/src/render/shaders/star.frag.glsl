uniform float uTemperature, uActivity, uConvection, uBeams, uSpin;

void main() {
  Ray ray = bodyRay();
  vec2 hit = hitSphere(ray.o, ray.d, 1.0);
  // Filmed through a dense filter: cool stars go amber, hot ones keep their blue.
  float shown = uTemperature * mix(0.52, 1.0, smoothstep(6500.0, 10500.0, uTemperature));
  vec3 tint = blackbody(shown);
  float b = dot(ray.o, ray.d);
  vec3 closest = ray.o - b * ray.d;
  float rim = length(closest);
  vec3 color = vec3(0.0);
  float alpha = 0.0;

  if (hit.x < 1e8 && hit.x > ray.start) {
    vec3 n = normalize(ray.o + ray.d * hit.x);
    float mu = max(-dot(n, ray.d), 0.0);
    float px = (hit.x - ray.start) * uPixel / max(mu, 0.2);
    vec3 p = n + uSeed;
    vec3 flow = noise4(p * 5.0 + uTime * 0.02).xyz - 0.5;
    float coarse = mix(fbmLod(p + flow * 0.08, 13.0, px, 6), fbm(p * 2.2 + flow * 0.8 + uTime * 0.01, 5), uConvection);
    // Granulation: bright cells split by dark lanes, boiling slowly.
    float show = smoothstep(0.014, 0.004, px);
    vec3 wobble = (noise4(p * 40.0 + uTime * 0.03).xyz - 0.5) * 0.9;
    float lanes = mix(0.45, cells(OCTAVE * p * 62.0 + wobble + flow * 2.0), show);
    float grain = mix(0.45, cells(OCTAVE * p * 23.0 + wobble * 0.7 + uTime * 0.01), smoothstep(0.03, 0.01, px));
    // Close in, the big cells break into real granules a few hundred kilometres across.
    float near = smoothstep(0.0032, 0.0009, px);
    float tiny = near > 0.0 ? cells(OCTAVE * p * 260.0 + wobble * 2.0 + flow * 5.0) : 0.45;
    lanes = mix(lanes, lanes * 0.45 + tiny * 0.55, near);
    float cells = 1.08 - 0.3 * lanes * lanes - 0.2 * grain;
    float belt = exp(-pow((abs(n.z) - 0.32) / 0.2, 2.0));
    float mag = fbmLod(p * vec3(1.0, 1.0, 1.4) + 11.0 + flow * 0.05, 4.2, px, 8);
    float spot = smoothstep(0.66, 0.74, mag + 0.06 * belt * uActivity) * uActivity;
    float plage = smoothstep(0.56, 0.68, mag + 0.05 * belt) * uActivity * (1.0 - spot);
    float heat = (0.55 + 0.9 * coarse) * cells * (1.0 - 0.88 * spot) + plage * 0.5 * lanes;
    float limb = mix(0.2, 1.0, pow(mu, 0.6));
    vec3 hot = blackbody(shown * 1.4), cool = blackbody(shown * 0.6);
    vec3 surface = mix(cool, mix(tint, hot, smoothstep(0.7, 1.3, heat)), smoothstep(0.15, 0.75, heat));
    color = surface * heat * limb * 1.25;
    color += cool * pow(1.0 - mu, 4.0) * 1.2;
    alpha = 1.0;
  }

  // Corona: streamers combed outwards, plus prominence arcs hugging the limb.
  if (alpha < 1.0 && (b < -ray.start || uInside)) {
    float outward = 0.0;
    if (b > -ray.start) {
      // Looking away from the star from inside its glow: what is left thins out with angle.
      rim = length(ray.o); closest = ray.o; outward = b / rim;
    }
    float h = max(rim - 1.0, 0.0);
    vec3 dir = closest / max(rim, 1e-4);
    float streamer = fbm(dir * 3.2 + uSeed + vec3(0.0, 0.0, uTime * 0.004), 5);
    float fine = fbm(dir * 14.0 + uSeed - uTime * 0.01, 4);
    float glow = exp(-h * 11.0) * 1.5 + pow(1.0 + h * 2.4, -5.5) * (0.25 + 1.6 * pow(streamer, 2.5) + 0.35 * fine);
    glow *= smoothstep(3.8, 1.6, rim) * (1.0 - 0.85 * smoothstep(0.0, 0.9, outward));
    vec3 q = dir * 9.0 + uSeed;
    float loops = fbm(q + vec3(h * 9.0) + noise4(q * 2.0).xyz * 0.7 - uTime * 0.012, 5);
    float prom = (1.0 - smoothstep(0.0, 0.1, outward)) * smoothstep(0.58, 0.8, loops) * smoothstep(0.15, 0.0, h) * smoothstep(0.52, 0.62, noise(dir * 3.0 + uSeed + 5.0)) * uActivity;
    color += tint * glow * 0.9 + vec3(1.0, 0.25, 0.12) * tint * prom * 5.0;
    alpha = clamp(glow * 0.6 + prom, 0.0, 1.0);
  }

#ifdef IS_NEUTRON
  // Twin beams tilted from the spin axis, and a dipole field drawn as glowing plasma.
  float spin = uTime * 6.2832 * uSpin;
  vec3 axis = normalize(vec3(0.6 * cos(spin), 0.6 * sin(spin), 0.8));
  vec2 seg = hitSphere(ray.o, ray.d, 38.0);
  float t0 = max(seg.x, ray.start), t1 = alpha >= 1.0 && hit.x < 1e8 ? hit.x : seg.y;
  float dt = (t1 - t0) / 56.0, j = hash12(gl_FragCoord.xy + fract(uTime) * 61.0);
  if (dt > 0.0) for (int i = 0; i < 56; i++) {
    vec3 p = ray.o + ray.d * (t0 + dt * (float(i) + j));
    float r = length(p), z = dot(p, axis), side = length(p - z * axis);
    float w = 0.25 + abs(z) * 0.075;
    float beam = exp(-pow(side / w, 2.0)) * smoothstep(0.8, 2.0, abs(z)) / (1.0 + abs(z) * 0.16) * smoothstep(38.0, 18.0, r);
    beam *= 0.6 + 0.8 * noise(vec3(side * 3.0, abs(z) * 0.7 - uTime * 6.0, 1.0));
    float s2 = side * side / (r * r + 1e-3);
    float shell = r / max(s2, 0.02);
    float lines = exp(-pow(sin(shell * 0.55), 2.0) * 26.0) * exp(-r * 0.16) * smoothstep(1.0, 1.8, r) * step(shell, 26.0);
    color += (vec3(0.45, 0.68, 1.0) * beam * uBeams * 0.62 + vec3(0.42, 0.4, 1.0) * lines * 0.07) * dt;
  }
  alpha = clamp(max(alpha, dot(color, vec3(0.25))), 0.0, 1.0);
#endif
  outColor = vec4(color, alpha) * uFade;
}
