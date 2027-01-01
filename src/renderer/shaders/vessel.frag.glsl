in vec3 vWorld;
in vec3 vNormal;
in vec3 vColor;
in vec3 vMaterial; // roughness, glow, metal (0..1) or cloth (2)
in vec3 vLocal;
out vec4 oColor;
uniform sampler2D uSky;
uniform sampler2D uNoise;
uniform sampler2DShadow uShadowMap;
uniform vec4 uClip;  // y: hide everything below this height
uniform float uAlpha;

vec3 sky(vec3 dir, float lod) { return unpack(textureLod(uSky, skyUv(dir), lod).rgb); }

void main() {
  if (vWorld.y < uClip.y) discard;
  vec3 toEye = uCamera.xyz - vWorld;
  float distance = length(toEye);
  vec3 V = toEye / distance;
  vec3 N = normalize(vNormal);
  if (dot(N, V) < 0.0) N = -N;
  vec3 L = uLight.xyz;
  float cloth = step(1.5, vMaterial.z);
  float metal = cloth > 0.0 ? 0.0 : vMaterial.z;

  // Salt streaks and worn paint.
  float wear = texture(uNoise, vLocal.zy * vec2(0.05, 0.021) + vLocal.x * 0.013).r;
  vec3 base = vColor * (0.86 + 0.28 * wear);
  float rough = clamp(vMaterial.x + (wear - 0.5) * 0.15, 0.08, 1.0);
  rough *= 1.0 - 0.3 * uWind.w;

  vec3 sp = (uShadow * vec4(vWorld + N * 0.05, 1.0)).xyz;
  float shadow = 0.0;
  vec2 texel = 0.7 / vec2(textureSize(uShadowMap, 0));
  for (int i = 0; i < 4; i++) {
    vec2 o = vec2(i & 1, i >> 1) * 2.0 - 1.0;
    shadow += 0.25 * texture(uShadowMap, vec3(sp.xy + o * texel, sp.z - 0.0016));
  }
  vec3 light = uLightColor.rgb * shadow;

  float nl = max(dot(N, L), 0.0);
  float nv = max(dot(N, V), 0.03);
  vec3 H = normalize(L + V);
  float a2 = sq(sq(rough));
  float d = a2 / (PI * sq(sq(max(dot(N, H), 0.0)) * (a2 - 1.0) + 1.0));
  float k = sq(rough + 1.0) / 8.0;
  float visible = 1.0 / (4.0 * (nl * (1.0 - k) + k) * (nv * (1.0 - k) + k));
  vec3 f0 = mix(vec3(0.04), base, metal);
  vec3 grazing = f0 + (1.0 - f0) * pow(1.0 - max(dot(V, H), 0.0), 5.0);

  vec3 above = sky(vec3(0.0, 1.0, 0.0), 6.0);
  vec3 aside = sky(normalize(vec3(N.x, 0.15, N.z) + 1e-3), 5.0);
  // The sea below sends back little light.
  vec3 ambient = mix(aside * 0.45, above, 0.5 + 0.5 * N.y) * mix(0.35, 1.0, smoothstep(-1.0, 0.3, N.y));
  vec3 diffuse = base * (1.0 - metal) * (light * nl / PI + ambient);
  vec3 color = diffuse + grazing * d * visible * light * nl;
  // Sunlight shines through sails.
  color += cloth * base * light * max(0.0, -dot(N, L)) * 0.2;

  vec3 R = reflect(-V, N);
  vec3 env = R.y > 0.0 ? sky(R, rough * 5.0) : sky(vec3(R.x, -R.y * 0.4, R.z), 4.0) * 0.3;
  vec3 rim = f0 + (max(vec3(1.0 - rough), f0) - f0) * pow(1.0 - nv, 5.0);
  color += env * rim * (1.0 - 0.6 * rough);

  if (uFlash.w > 0.0) color += base * FLASH_COLOR * uFlash.w * (0.3 + 1.1 * max(0.0, dot(N, normalize(vec3(uFlash.x, 0.4, uFlash.z)))));
  color += base * searchlight(vWorld) * max(0.0, dot(N, -uSpotDir.xyz)) * 0.3;
  color += vColor * vMaterial.y;

  vec3 haze = sky(normalize(vec3(-V.x, 0.035, -V.z)), 3.0);
  color = mix(haze, color, exp(-distance * uView.w));
  oColor = vec4(min(color, 200.0), 1.0) * uAlpha;
}
