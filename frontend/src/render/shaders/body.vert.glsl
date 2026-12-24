// Shared by every celestial body. Draws a camera-facing quad that just covers the body, or the
// whole screen once the camera is close. Rays are handed over in units of the body's radius.
precision highp float;
uniform vec3 uCenter;   // camera -> body, in body radii
uniform float uBound;   // radius that must be covered, in body radii
uniform bool uInside;
out vec3 vOrigin;       // a point on the ray, relative to the body centre
out vec3 vView;         // ray direction, not normalised

void main() {
  vec3 right = vec3(viewMatrix[0].x, viewMatrix[1].x, viewMatrix[2].x);
  vec3 up = vec3(viewMatrix[0].y, viewMatrix[1].y, viewMatrix[2].y);
  vec3 back = vec3(viewMatrix[0].z, viewMatrix[1].z, viewMatrix[2].z);
  if (uInside) {
    vView = right * position.x / projectionMatrix[0][0] + up * position.y / projectionMatrix[1][1] - back;
    vOrigin = -uCenter;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  } else {
    float d = length(uCenter);
    vec3 axis = uCenter / d;
    vec3 u = normalize(cross(abs(dot(axis, up)) > 0.99 ? right : up, axis));
    vec3 v = cross(axis, u);
    float half_ = 1.01 * uBound / sqrt(max(1.0 - (uBound * uBound) / (d * d), 0.05));
    vOrigin = (u * position.x + v * position.y) * half_;
    vView = axis + vOrigin / d;
    gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * vView, 1.0);
    gl_Position.z = 0.0;
  }
}
