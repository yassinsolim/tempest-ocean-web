in vec2 vUv;
out vec4 oColor;
void main() { oColor = vec4(pack(skyColor(skyDir(vUv), false)), 1.0); }
