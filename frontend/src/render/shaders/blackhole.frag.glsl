// Light is traced along curved paths around a non-rotating (Schwarzschild) black hole.
// Lengths are in units of the horizon radius. The far sky is read from a cube map.
uniform samplerCube uSky;
uniform vec4 uDisk;      // brightness, outer edge, temperature, jets
uniform mat3 uToWorld;
uniform float uFall;     // 0: hovering, 1: falling freely from far away
const float ISCO = 3.0;  // innermost stable orbit

vec4 diskColor(vec3 p, vec3 dir) {
  float r = length(p.xy);
  if (r < ISCO * 0.82 || r > uDisk.y) return vec4(0.0);
  float x = (r - ISCO) / (uDisk.y - ISCO);
  float phi = atan(p.y, p.x);
  // Orbital shear would wind the pattern up forever, so two copies cross-fade.
  float omega = 1.9 / pow(r, 1.5);
  float cycle = uTime * 0.05, streak = 0.0;
  for (int k = 0; k < 2; k++) {
    float f = fract(cycle + 0.5 * float(k));
    float a = phi - omega * (f * 20.0 + 6.0);
    vec3 q = vec3(cos(a) * 1.7, sin(a) * 1.7, r * 1.15 + float(k) * 17.0);
    vec3 w = noise4(q * 1.6).xyz - 0.5;
    float s = fbm(vec3(q.xy * 1.6, r * 3.4) + w * 0.9, 5) * 0.55 + fbm(vec3(q.xy * 3.5, r * 13.0) + w, 4) * 0.45;
    streak += s * (1.0 - abs(2.0 * f - 1.0));
  }
  float density = smoothstep(0.24, 0.72, streak) * smoothstep(ISCO * 0.82, ISCO * 1.12, r) * pow(1.0 - smoothstep(0.1, 1.0, x), 1.2);
  // Orbital speed gives Doppler beaming; gravity reddens the inner edge. Beaming is held back a
  // little, as film-makers do, so the receding side stays visible.
  float beta = sqrt(0.5 / max(r - 1.0, 0.6));
  vec3 vel = vec3(-p.y, p.x, 0.0) / r * beta;
  float g = sqrt(max(1.0 - 1.5 / r, 0.05)) / (1.0 + dot(vel, dir) * 0.62);
  float temp = uDisk.z * pow(ISCO / r, 0.62) * g;
  vec3 tone = blackbody(temp);
  float power = 5.2 * pow(ISCO / r, 1.7) * pow(g, 3.0) * uDisk.x;
  float tau = density * 3.4 / max(abs(dir.z), 0.14);
  float a = 1.0 - exp(-tau);
  return vec4(tone * power * (0.35 + 1.3 * density) * a, a);
}

void main() {
  Ray ray = bodyRay();
  float bound = 42.0;
  vec2 seg = hitSphere(ray.o, ray.d, bound);
  if (seg.x > 1e8 || seg.y < ray.start) { outColor = vec4(0.0); return; }
  float t = max(seg.x, ray.start);
  vec3 p = ray.o + ray.d * t, v = ray.d;
  // A falling camera sees light swept forwards. In rain (Painleve-Gullstrand) coordinates the ray
  // simply gains the fall speed, and the same equation of motion then holds through the horizon.
  float r0 = length(p), fall = uFall * sqrt(1.0 / r0);
  float energy = 1.0 + fall * dot(ray.d, p / r0);
  if (energy <= 0.02) { outColor = vec4(0.0, 0.0, 0.0, uFade); return; }
  // The lens stops down as the disk fills the view, and opens again in the dark beyond the horizon.
  float iris = mix(1.0, clamp(0.07 + 0.015 * r0 + 0.3 * smoothstep(1.0, 0.3, r0), 0.0, 1.0), uFall);
  float gain = min(pow(energy, -3.0), 3.5) * iris;
  v += fall * p / r0;
  vec3 h = cross(p, v);
  float h2 = dot(h, h);
  // Bending eases to nothing at the edge of the traced region so it meets the real sky.
  float ease = 1.0 - smoothstep(17.0, 38.0, sqrt(h2));
  float jitter = hash12(gl_FragCoord.xy + fract(uTime) * 61.0);
  vec3 color = vec3(0.0);
  float through = 1.0;
  bool swallowed = false;

  for (int i = 0; i < HOLE_STEPS; i++) {
    float r2 = dot(p, p), r = sqrt(r2);
    if (r < 1.0 && dot(p, v) < 0.0) { swallowed = true; break; }
    if (r > bound + 1.0 && dot(p, v) > 0.0) break;
    float dt = r < 1.0 ? 0.05 * r : clamp((r - 0.85) * 0.13, 0.025, 3.0);
    if (r < uDisk.y + 2.0) dt = min(dt, max(abs(p.z) * 0.8, 0.09 * r));
    if (i == 0) dt *= 0.4 + 0.6 * jitter;
    vec3 a1 = -1.5 * ease * h2 * p / (r2 * r2 * r);
    vec3 mid = p + v * dt * 0.5 + a1 * dt * dt * 0.125;
    float m2 = dot(mid, mid);
    vec3 a2 = -1.5 * ease * h2 * mid / (m2 * m2 * sqrt(m2));
    vec3 next = p + v * dt + a2 * dt * dt * 0.5;
    v += a2 * dt;
    if (uDisk.x > 0.0) {
      if (p.z * next.z < 0.0) {
        vec4 d = diskColor(mix(p, next, p.z / (p.z - next.z)), normalize(v));
        color += through * d.rgb; through *= 1.0 - d.a;
      }
      // Thin glowing haze above the disk softens its edge.
      float rho = length(next.xy);
      if (rho > 2.4 && rho < uDisk.y) {
        float hz = 0.05 * rho;
        float haze = exp(-next.z * next.z / (hz * hz)) * pow(ISCO / rho, 2.6) * smoothstep(uDisk.y, uDisk.y * 0.4, rho) * smoothstep(2.4, 3.4, rho);
        color += through * blackbody(uDisk.z * 0.8) * haze * 0.16 * dt * uDisk.x;
      }
    }
    if (uDisk.w > 0.0) {
      float z = abs(next.z), side = length(next.xy);
      float w = 0.35 + 0.075 * z;
      if (side < w * 3.0 && z > 1.2) {
        float knots = 0.45 + 1.1 * noise(vec3(next.xy / w * 1.4, z * 0.55 - uTime * 0.9)) * noise(vec3(1.0, 2.0, z * 0.23 - uTime * 0.5));
        float core = exp(-pow(side / w, 2.0)) * smoothstep(1.2, 3.5, z) * smoothstep(bound, 12.0, z) / (1.0 + 0.05 * z);
        color += through * vec3(0.4, 0.62, 1.0) * core * knots * 0.38 * uDisk.w * dt;
      }
    }
    p = next;
    if (through < 0.01) break;
  }
  if (!swallowed && through > 0.01) color += through * textureLod(uSky, uToWorld * normalize(v), 0.0).rgb;
  color *= gain;
  // Cross-fade to the un-lensed scene at the border.
  float edge = 1.0 - smoothstep(34.0, 40.0, sqrt(h2));
  float glowOnly = 1.0 - edge;
  outColor = vec4(color * edge, edge) * uFade;
  if (glowOnly >= 1.0) outColor = vec4(0.0);
}
