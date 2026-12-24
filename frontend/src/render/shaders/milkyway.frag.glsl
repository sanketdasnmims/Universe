// The Milky Way as seen from near the Sun. Baked once into a cube map, so it can afford detail.
precision highp float;
uniform mat3 uToGalactic;   // x to the galactic centre, z to the north pole
in vec3 vDir;
out vec4 outColor;

void main() {
  vec3 d = uToGalactic * normalize(vDir);
  float lat = asin(d.z), lon = atan(d.y, d.x);
  vec3 w = noise4(d * 3.0).xyz - 0.5, w2 = noise4(d * 9.0 + w * 2.0).xyz - 0.5;
  float centre = exp(-pow(lon / 0.85, 2.0));
  float width = 0.105 + 0.07 * exp(-pow(lon / 0.35, 2.0)) + 0.03 * w.x;
  float y = lat + w.y * 0.05;
  float band = exp(-pow(abs(y) / width, 1.35)) * (0.34 + 0.95 * centre);
  float bulge = exp(-length(vec2(lon * 0.85, lat * 1.35)) / 0.13) * 1.25;
  float cloud = fbm(d * 11.0 + w2 * 1.2, 7);
  float grain = fbm(d * 70.0 + w2, 5);
  float light = (band * (0.45 + 1.3 * cloud * cloud) + bulge) * (0.72 + 0.56 * grain);
  // The Great Rift: dust lanes hugging the plane, branching towards the centre.
  float rift = fbm(d * vec3(7.0, 7.0, 13.0) + w * 1.7 + 3.0, 7) * 0.62 + ridged(d * 14.0 + w2 * 2.0, 6) * 0.42;
  float lane = exp(-pow((y - 0.012 - 0.02 * sin(lon * 3.0)) / (0.062 + 0.03 * centre), 2.0));
  float dust = smoothstep(0.4, 0.7, rift + 0.2 * lane) * exp(-pow(y / 0.17, 2.0)) * (0.35 + 0.65 * lane) * 2.1;
  vec3 tone = mix(vec3(0.62, 0.74, 1.0), vec3(1.0, 0.79, 0.55), clamp(centre * 0.75 + bulge * 0.6, 0.0, 1.0));
  vec3 c = tone * light * exp(-dust * vec3(0.72, 0.95, 1.25));
  float hii = smoothstep(0.7, 0.86, noise(d * 26.0 + w2 * 2.5)) * exp(-pow(y / 0.05, 2.0)) * cloud;
  c += vec3(1.0, 0.25, 0.35) * hii * 0.2;
  outColor = vec4(c, 1.0);
}
