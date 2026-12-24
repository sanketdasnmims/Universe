// Fragment-side helpers that go with body.vert.glsl.
precision highp float;
uniform vec3 uCenter;
uniform bool uInside;
uniform mat3 uToBody;    // world -> body axes, z along the pole
uniform float uTime;
uniform float uPixel;    // angular size of a pixel
uniform float uFade;
uniform float uSeed;
in vec3 vOrigin;
in vec3 vView;
out vec4 outColor;

struct Ray { vec3 o; vec3 d; float start; };

Ray bodyRay() {
  Ray r;
  r.o = uToBody * vOrigin;
  r.d = normalize(uToBody * vView);
  r.start = uInside ? 0.0 : -length(uCenter) * length(vView);
  return r;
}
// Closest-approach form: keeps full precision however far away the camera is.
vec2 hitSphere(vec3 o, vec3 d, float radius) {
  float b = dot(o, d);
  vec3 perp = o - b * d;
  float h = radius * radius - dot(perp, perp);
  if (h < 0.0) return vec2(1e9, -1e9);
  h = sqrt(h);
  return vec2(-b - h, -b + h);
}
