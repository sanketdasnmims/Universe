// Light through an Ellis wormhole: two flat universes joined at a round throat of radius 1.
// `l` is distance through the throat, positive on this side; the sphere at l has radius sqrt(1 + l^2).
uniform samplerCube uSky, uFar;
uniform mat3 uToWorld;
uniform mat3 uTurn;     // how the far side is rotated relative to this one
uniform float uDepth;   // camera's l while flying through; large when just looking

void main() {
  Ray ray = bodyRay();
  vec3 d = ray.d, axis;
  float l;
  bool transit = uDepth < 100.0;
  if (transit) {
    axis = normalize(uToBody * -uCenter);
    l = uDepth;
  } else {
    vec2 seg = hitSphere(ray.o, ray.d, 9.0);
    if (seg.x > 1e8 || seg.y < ray.start) { outColor = vec4(0.0); return; }
    vec3 p = ray.o + ray.d * max(seg.x, ray.start);
    float r = max(length(p), 1.0001);
    axis = p / r;
    l = sqrt(r * r - 1.0);
  }
  float pl = dot(d, axis);
  vec3 side = d - axis * pl;
  float across = length(side);
  side = across > 1e-6 ? side / across : normalize(cross(axis, vec3(0.31, 0.7, 0.64)));
  float b = across * sqrt(1.0 + l * l), phi = 0.0;
  float glow = 0.0;
  for (int i = 0; i < 220; i++) {
    if (abs(l) > 14.0 && l * pl > 0.0) break;
    float ds = 0.03 + 0.05 * abs(l);
    float mid = l + pl * ds * 0.5, m2 = 1.0 + mid * mid;
    phi += b / m2 * ds;
    pl += b * b * mid / (m2 * m2) * ds;
    l += pl * ds;
    glow += ds * exp(-l * l * 9.0);
  }
  float r = sqrt(1.0 + l * l);
  vec3 out_ = axis * cos(phi) + side * sin(phi), along = side * cos(phi) - axis * sin(phi);
  vec3 v = normalize(abs(pl) * out_ + b / r * along);
  vec3 color;
  if (l > 0.0) color = textureLod(uSky, uToWorld * v, 0.0).rgb;
  else {
    v -= 2.0 * dot(v, axis) * axis;   // keeps "ahead" ahead on the way through
    color = textureLod(uFar, uTurn * (uToWorld * v), 0.0).rgb * 1.15;
  }
  // Light that lingers near the throat picks up a faint rim.
  color += vec3(0.5, 0.68, 1.0) * 0.012 * pow(min(glow, 6.0), 2.0) * (transit ? 0.4 : 1.0);
  float edge = transit ? 1.0 : 1.0 - smoothstep(6.0, 8.6, b);
  outColor = vec4(color * edge, edge) * uFade;
}
