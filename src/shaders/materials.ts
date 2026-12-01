import {
  Color,
  DoubleSide,
  FrontSide,
  Matrix4,
  MeshDepthMaterial,
  RGBADepthPacking,
  ShaderChunk,
  ShaderMaterial,
  UniformsLib,
  UniformsUtils,
  Vector2,
  Vector3,
  Vector4,
} from 'three';
import { globalEngine } from '../engine/globalEngine';
import { LoadableTexture, textureLoader } from '../engine/loaders';
import { threeutils } from '../engine/threeUtils';
import {
  cloudsChunk,
  colorutils,
  falloff,
  fit,
  fogChunk,
  globalUBO,
  linearstep,
  lut,
  sinenoise,
  transformUV,
} from './chunks';

const searchStr = 'directLight.color *= ';
let tweakedLightsFragment = ShaderChunk.lights_fragment_begin;
let startStr = tweakedLightsFragment.indexOf(searchStr);
const shadowIndex = 0;

while (startStr !== -1) {
  const endStr = tweakedLightsFragment.indexOf(';', startStr);
  const fullStatement = tweakedLightsFragment.substring(startStr, endStr);
  const expr = fullStatement.substring(searchStr.length);
  tweakedLightsFragment = tweakedLightsFragment.replace(
    `${fullStatement};`,
    `
        float shadowTransition = linearstep(csmOptions.z, csmOptions.w, length(csmTarget - wPos));

        float _shadow${shadowIndex} = shadowTransition < 0.999 && ${expr};
        float _csmShadow${shadowIndex} = shadowTransition > 0.001 ? getShadow(csmMap, vec2(csmOptions.x), csmBiases.y, csmOptions.y, vCsmShadowCoord) : 1.0;

        // shorten range and smooth shadow borders so shadowmap pixels are less obvious
        _shadow${shadowIndex} = smoothstep(0.1, 0.9, _shadow${shadowIndex});
        _csmShadow${shadowIndex} = smoothstep(0.1, 1.0, _csmShadow${shadowIndex});

        #ifndef IS_INTERIOR
            _shadow${shadowIndex} = mix(_shadow${shadowIndex}, _csmShadow${shadowIndex}, shadowTransition);
        #endif

        // same as three.js
        directLight.color = directLight.color * _shadow${shadowIndex};
    `
  );
  startStr = tweakedLightsFragment.indexOf(searchStr);
}

const phongVertexShader = `
    #define PHONG

    ${globalUBO}
    ${sinenoise}
    ${fit}

    varying vec3 vViewPosition;

    uniform mat4 csmMatrix;
    uniform vec2 csmBiases;
    varying vec4 vCsmShadowCoord;
    varying vec3 wPos;

    #include <common>
    #include <uv_pars_vertex>
    #include <color_pars_vertex>
    #include <normal_pars_vertex>

    #ifdef USE_SKINNING
            uniform mat4 bindMatrix;
            uniform mat4 bindMatrixInverse;
            uniform sampler2D boneTexture;
            uniform int boneTextureSize;

        #ifdef IS_CHARACTER
            attribute int instanceID;
            mat4 getBoneMatrix(const in float i) {
                int x = int(i) * 4;
                vec4 v1 = texelFetch(boneTexture, ivec2(x, instanceID), 0);
                vec4 v2 = texelFetch(boneTexture, ivec2(x + 1, instanceID), 0);
                vec4 v3 = texelFetch(boneTexture, ivec2(x + 2, instanceID), 0);
                vec4 v4 = texelFetch(boneTexture, ivec2(x + 3, instanceID), 0);
                mat4 bone = mat4(v1, v2, v3, v4);
                return bone;
            }
        #else
            mat4 getBoneMatrix( const in float i ) {
                float j = i * 4.0;
                float x = mod( j, float( boneTextureSize ) );
                float y = floor( j / float( boneTextureSize ) );
                float dx = 1.0 / float( boneTextureSize );
                float dy = 1.0 / float( boneTextureSize );
                y = dy * ( y + 0.5 );
                vec4 v1 = texture2D( boneTexture, vec2( dx * ( x + 0.5 ), y ) );
                vec4 v2 = texture2D( boneTexture, vec2( dx * ( x + 1.5 ), y ) );
                vec4 v3 = texture2D( boneTexture, vec2( dx * ( x + 2.5 ), y ) );
                vec4 v4 = texture2D( boneTexture, vec2( dx * ( x + 3.5 ), y ) );
                mat4 bone = mat4( v1, v2, v3, v4 );
                return bone;
            }
        #endif
    #endif

    #if defined(MULTICOLOR) || defined(USE_RAMP)
        attribute vec2 colorInfo;
        varying vec2 vColorInfo;
    #endif

    #if defined(SHAKE) || defined(GRASS)
        float hash13(vec3 p3) {
            p3  = fract(p3 * .1031);
            p3 += dot(p3, p3.zyx + 31.32);
            return fract((p3.x + p3.y) * p3.z);
        }
    #endif

    #ifdef REACT_CHARACTER
        uniform vec3 charPos;
        uniform float charSpeed;
    #endif

    #ifdef RANDOM_ATTRIB
        attribute vec4 random;
        varying vec4 vRand;
    #endif

    #ifdef IS_CHARACTER
        attribute float instanceSeed;
        varying float vSeed;
    #endif

    #include <shadowmap_pars_vertex>

    void main() {
        #include <uv_vertex>
        #include <beginnormal_vertex>
        #include <skinbase_vertex>
        #include <skinnormal_vertex>
        #include <defaultnormal_vertex>
        #include <normal_vertex>
        #include <begin_vertex>
        #include <skinning_vertex>

        #ifdef IS_CHARACTER
            vSeed = instanceSeed;
        #endif

        #ifdef RANDOM_ATTRIB
            vRand = random;
        #endif

        vec4 mvPosition = vec4(transformed, 1.0);

        #ifdef PLANE_FACE_CHARACTER
            mvPosition.xz = vec2(viewMatrix[0][0], viewMatrix[2][0]) * mvPosition.x;
        #endif

        #ifdef USE_INSTANCING
            mvPosition = instanceMatrix * mvPosition;
        #endif

        vec4 worldPosition = modelMatrix * mvPosition;

        wPos = worldPosition.xyz;
        vec4 _wPos = worldPosition;

        #if defined(USE_RAMP)
            vColorInfo = colorInfo;
        #endif

        #ifdef SHAKE
            float mult = 1.0;
            #if defined(USE_RAMP)
                mult = colorInfo.y;
            #endif

            #ifdef USE_INSTANCING
                float seed = hash13(instanceMatrix[3].xyz);
            #else
                float seed = hash13(_wPos.xyz);
            #endif

            #ifdef LIGHTWIRES
                float peri = _wPos.z * 0.05;
                float ttotal = (sin(time * 0.2 + peri) + 1.0) * 0.5;
                float amp = mult * ttotal * 0.75;
                _wPos.x += sin(time * 0.5 + peri) * amp;
            #else
                float disp = smoothstep(0.0, 2.0, mvPosition.y);
                float peri = _wPos.y * 0.3;
                float ttotal = (sin(time * (0.4 + 0.2 * seed) + seed * 120.2) + 1.0) * 0.5;
                float amp = seed * disp * mult * ttotal * 0.2;
                _wPos.x += sin(seed * 21.23 + time * 1.0 + peri) * amp;
                _wPos.z += sin(seed * 3.23 + time * 1.5 + peri) * amp;
            #endif
        #endif

        #ifdef GRASS
            float mult = step(0.1, position.y);
            vec3 grassPos = instanceMatrix[3].xyz;
            float grassdisp = 0.1 + 0.2 * random.x;
            float grassspeed = 0.25 + 0.3 * random.y;
            _wPos.x += sinenoise1(vec3(grassPos.x, 0.0, grassPos.z) * vec3(0.05) + time * grassspeed) * grassdisp * mult;
            _wPos.z += sinenoise1(vec3(grassPos.x, 0.0, grassPos.z) * vec3(0.1) + vec3(313.123) + time * grassspeed) * grassdisp * mult;

            vec3 grassCharDir = _wPos.xyz - charPos;
            float dist = length(grassCharDir);
            vec3 disp = normalize(grassCharDir) * fit(dist, 0.0, fit(charSpeed, 0.0, 0.01, 0.0, 1.25), 1.0, 0.0) * mult * 15.0 * charSpeed;
            _wPos.xz += disp.xz;
        #endif

        vec4 vPos = viewMatrix * _wPos;
        vViewPosition = -vPos.xyz;
        gl_Position = projectionMatrix * vPos;

        #include <shadowmap_vertex>

        vec3 csmWorldNormal = inverseTransformDirection(transformedNormal, viewMatrix);
        vec4 cmsWorldPosition = worldPosition + vec4(csmWorldNormal * csmBiases.x, 0);
        vCsmShadowCoord = csmMatrix * cmsWorldPosition;
    }
`;

const phongFragmentShader = `
    #define PHONG

    ${globalUBO}
    ${linearstep}
    ${fit}
    ${colorutils}
    ${fogChunk}

    uniform vec3 diffuse;
    uniform vec3 emissive;
    uniform vec3 specular;
    uniform float shininess;
    uniform float opacity;

    #ifdef IS_CHARACTER
        varying float vSeed;
    #endif

    #if defined(IS_TERRAIN) || defined(IS_INF_TERRAIN)
        uniform sampler2D tMasks;
        uniform sampler2D tTerrNoises;
        uniform sampler2D tTerrDetails;
        uniform vec3 grassColor1;
        uniform vec3 grassColor2;
    #endif

    #if defined(USE_RAMP)
        uniform sampler2D tRamp;
        varying vec2 vColorInfo;

        float getRamp(float index) {
            const float rampStep = 1.0 / 100.0;
            return 1.0 - index * rampStep + rampStep * 0.5;
        }
    #endif

    #ifdef RECEIVE_SHADOW_CLOUDS
        uniform sampler2D tCloudsTop;
    #endif

    uniform sampler2D csmMap;
    uniform vec4 csmOptions;
    uniform vec2 csmBiases;
    uniform vec3 csmTarget;
    varying vec4 vCsmShadowCoord;
    varying vec3 wPos;

    float lineFade(vec3 p, float size, float amount) {
        float h = size * 0.5;
        return 1.0 - step(amount * 1.01, (abs(mod(p.y, size) - h) / h));
    }

    float sphereFade(vec3 p, float size, float amount) {
        float h = size * 0.5;
        return clamp(1.0 - step(amount * 1.85, length(mod(p, size) - h) / h), 0.0, 1.0);
    }

    #include <common>
    #include <packing>
    #include <uv_pars_fragment>
    #include <map_pars_fragment>
    #include <bsdfs>
    #include <lights_pars_begin>
    #include <normal_pars_fragment>
    #include <lights_phong_pars_fragment>
    #include <shadowmap_pars_fragment>

    #ifdef RANDOM_ATTRIB
        varying vec4 vRand;
    #endif

    void main() {
        #ifndef IS_CHARACTER
            float dist = length(wPos - cameraPosition);
            float showAmount = lineFade(wPos, 0.015, linearstep(1.5, 2.0, dist));
            if (showAmount < 0.001) discard;
        #endif

        vec4 diffuseColor = vec4(diffuse, opacity);

        ReflectedLight reflectedLight = ReflectedLight( vec3( 0.0 ), vec3( 0.0 ), vec3( 0.0 ), vec3( 0.0 ) );
        vec3 totalEmissiveRadiance = emissive;
        #include <specularmap_fragment>
        #include <normal_fragment_begin>

        // accumulation
        #include <lights_phong_fragment>

        // include <lights_fragment_begin>
        ${tweakedLightsFragment}

        #include <lights_fragment_end>

        vec3 diffuseSpecular = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + reflectedLight.directSpecular + reflectedLight.indirectSpecular;

        #if NUM_DIR_LIGHTS > 0 && defined(USE_RAMP)
            DirectionalLight rampLight = directionalLights[0];
            float rampX = fit(dot(geometry.normal, rampLight.direction), -1.0, 1.0, 0.0, 1.0) * _shadow0;
            float rampStep = 1.0 / 100.0;

            #ifdef IS_TERRAIN
                vec4 terrain = texture2D(tMasks, vUv);
                float path = smoothstep(0.35, 0.4, terrain.b);
                float road = smoothstep(0.35, 0.4, terrain.r);
                float bridge = terrain.a;

                vec3 colorGrass;
                vec3 colorPath;
                vec3 colorRoad;
                vec3 colorSand;
                vec3 colorBridge;

                if (path < 1.0) {
                    colorGrass = mix(texture2D(tRamp, vec2(rampX, getRamp(48.0))).rgb, texture2D(tRamp, vec2(rampX, getRamp(49.0))).rgb, texture2D(tTerrNoises, wPos.xz * 0.03).r);
                    float maskGrass1 = texture2D(tTerrNoises, wPos.xz * 0.05).r;
                    float maskGrass2 = texture2D(tTerrNoises, wPos.xz * 0.1).r;
                    colorGrass = mix(colorGrass, grassColor1, texture2D(tTerrDetails, wPos.xz * 0.25).b * fit(_shadow0, 0.0, 1.0, 0.2, 1.0) * pow(maskGrass1, 2.0));
                    colorGrass = mix(colorGrass, grassColor2, texture2D(tTerrDetails, wPos.xz * 0.25).a * fit(_shadow0, 0.0, 1.0, 0.2, 1.0) * pow(maskGrass2, 2.0));
                }

                if (path > 0.0) {
                    colorPath = texture2D(tRamp, vec2(rampX, getRamp(50.0))).rgb;
                    colorPath += fit(texture2D(tTerrDetails, wPos.xz * 0.25).g, 0.0, 1.0, 0.0, 0.05) * fit(_shadow0, 0.0, 1.0, 0.3, 1.0);
                }

                diffuseSpecular = mix(colorGrass, colorPath, path);

                if (road > 0.0) {
                    colorRoad = texture2D(tRamp, vec2(rampX, getRamp(52.0))).rgb;
                    colorRoad += fit(texture2D(tTerrDetails, wPos.xz * 0.5).r, 0.0, 1.0, 0.0, 0.05) * fit(_shadow0, 0.0, 1.0, 0.3, 1.0);
                    colorRoad = mix(colorRoad, texture2D(tRamp, vec2(rampX, getRamp(63.0))).rgb, smoothstep(0.6, 0.65, texture2D(map, vUv).r));
                    diffuseSpecular = mix(diffuseSpecular, colorRoad, road);
                }

                if (terrain.g > 0.0) {
                    colorSand = mix(texture2D(tRamp, vec2(rampX, getRamp(56.0))).rgb, texture2D(tRamp, vec2(rampX, getRamp(57.0))).rgb, texture2D(tTerrNoises, (wPos.xz + 63.6354) * 0.05).g);
                    colorSand += fit(texture2D(tTerrDetails, wPos.xz * 1.0).r, 0.0, 1.0, 0.0, 0.3) * fit(_shadow0, 0.0, 1.0, 0.3, 1.0) * texture2D(tTerrNoises, wPos.xz * 1.5).r;
                    diffuseSpecular = mix(diffuseSpecular, colorSand, terrain.g);
                }

                if (bridge > 0.0) {
                    colorBridge = mix(texture2D(tRamp, vec2(rampX, getRamp(54.0))).rgb, texture2D(tRamp, vec2(rampX, getRamp(55.0))).rgb, texture2D(tTerrNoises, (wPos.xz + 63.6354) * 0.03).r);
                    diffuseSpecular = mix(diffuseSpecular, colorBridge, bridge);
                }

                float beachZone = step(50.0, wPos.x);
                if (beachZone > 0.0) {
                    float seaYLevel = -0.815 + (sin(time * 0.5 + 23.124) + sin(time * 0.15 + 3213.32)) * 0.2 + (sin(time + wPos.z) * 0.01);
                    diffuseSpecular = mix(diffuseSpecular, vec3(1.0), step(wPos.y, seaYLevel + 0.025) * beachZone);
                }
            #elif defined(IS_INF_TERRAIN)
                float az = abs(wPos.z);
                float curveT = smoothstep(94.0, 210.0, az);
                float roadCenter = 14.0 + curveT * (sin(wPos.z * 0.0041) * 22.0 + sin(wPos.z * 0.00173 + 1.7) * 16.0);
                float roadSlope = curveT * (0.0041 * 22.0 * cos(wPos.z * 0.0041) + 0.00173 * 16.0 * cos(wPos.z * 0.00173 + 1.7));
                float roadDx = abs(wPos.x - roadCenter) * inversesqrt(1.0 + roadSlope * roadSlope);
                float road = 1.0 - smoothstep(5.35, 6.15, roadDx);

                float distFromVillage = max(max(az - 86.0, 0.0), max(-wPos.x - 55.0, 0.0));
                float desertFactor = smoothstep(0.0, 72.0, distFromVillage);
                float eastBeachFactor = smoothstep(roadCenter + 5.8, roadCenter + 14.0, wPos.x);

                vec3 colorGrass = mix(
                    texture2D(tRamp, vec2(rampX, getRamp(48.0))).rgb,
                    texture2D(tRamp, vec2(rampX, getRamp(49.0))).rgb,
                    texture2D(tTerrNoises, wPos.xz * 0.03).r
                );
                float maskGrass1 = texture2D(tTerrNoises, wPos.xz * 0.05).r;
                float maskGrass2 = texture2D(tTerrNoises, wPos.xz * 0.1).r;
                colorGrass = mix(colorGrass, grassColor1, texture2D(tTerrDetails, wPos.xz * 0.25).b * fit(_shadow0, 0.0, 1.0, 0.2, 1.0) * pow(maskGrass1, 2.0));
                colorGrass = mix(colorGrass, grassColor2, texture2D(tTerrDetails, wPos.xz * 0.25).a * fit(_shadow0, 0.0, 1.0, 0.2, 1.0) * pow(maskGrass2, 2.0));

                float sandNoise = texture2D(tTerrNoises, (wPos.xz + 63.6354) * 0.05).g;
                float duneNoise = texture2D(tTerrNoises, (wPos.xz * 0.017 + 12.4)).r;
                vec3 colorSand = mix(
                    texture2D(tRamp, vec2(rampX, getRamp(56.0))).rgb,
                    texture2D(tRamp, vec2(rampX, getRamp(57.0))).rgb,
                    sandNoise
                );
                colorSand += fit(texture2D(tTerrDetails, wPos.xz * 1.0).r, 0.0, 1.0, 0.0, 0.26) * fit(_shadow0, 0.0, 1.0, 0.3, 1.0) * texture2D(tTerrNoises, wPos.xz * 1.5).r;

                float slopeVal = clamp(1.0 - geometry.normal.y, 0.0, 1.0);
                vec3 colorOchre = mix(
                    texture2D(tRamp, vec2(rampX, getRamp(54.0))).rgb,
                    texture2D(tRamp, vec2(rampX, getRamp(55.0))).rgb,
                    duneNoise
                );
                vec3 colorDesert = mix(colorSand, colorOchre, clamp(duneNoise * 0.45 + smoothstep(0.06, 0.28, slopeVal) * 0.55, 0.0, 1.0));

                diffuseSpecular = mix(colorGrass, colorDesert, desertFactor);
                diffuseSpecular = mix(diffuseSpecular, colorSand, eastBeachFactor);

                if (road > 0.0) {
                    vec3 colorRoad = texture2D(tRamp, vec2(rampX, getRamp(52.0))).rgb;
                    colorRoad += fit(texture2D(tTerrDetails, wPos.xz * 0.5).r, 0.0, 1.0, 0.0, 0.05) * fit(_shadow0, 0.0, 1.0, 0.3, 1.0);
                    colorRoad += fit(texture2D(tTerrDetails, wPos.xz * 1.5).r, 0.0, 1.0, 0.0, 0.025) * fit(_shadow0, 0.0, 1.0, 0.4, 1.0);

                    // High quality antialiased road lane markings
                    float dashFrac = fract(wPos.z * 0.11);
                    float dashMask = smoothstep(0.0, 0.04, dashFrac) * (1.0 - smoothstep(0.40, 0.44, dashFrac));
                    float centerStripe = (1.0 - smoothstep(0.12, 0.17, roadDx)) * dashMask;

                    float edgeStripe = smoothstep(4.70, 4.74, roadDx) * (1.0 - smoothstep(4.88, 4.92, roadDx));
                    float roadMarkings = clamp(centerStripe + edgeStripe, 0.0, 1.0);

                    vec3 whitePaint = texture2D(tRamp, vec2(rampX, getRamp(63.0))).rgb;
                    colorRoad = mix(colorRoad, whitePaint, roadMarkings);

                    // Smooth subtle roadside shoulder transition
                    float shoulderBlend = smoothstep(4.95, 5.45, roadDx);
                    vec3 shoulderTone = mix(colorRoad, colorDesert, 0.4);
                    colorRoad = mix(colorRoad, shoulderTone, shoulderBlend);

                    diffuseSpecular = mix(diffuseSpecular, colorRoad, road);
                }

                float beachZone = step(roadCenter + 18.0, wPos.x);
                if (beachZone > 0.0) {
                    float seaYLevel = -0.815 + (sin(time * 0.5 + 23.124) + sin(time * 0.15 + 3213.32)) * 0.2 + (sin(time + wPos.z) * 0.01);
                    diffuseSpecular = mix(diffuseSpecular, vec3(1.0), step(wPos.y, seaYLevel + 0.025) * beachZone);
                }
            #else
                #ifdef GRASS
                    const float grassPatches = 8.0;
                    const float grassPatchStep = 1.0 / grassPatches;
                    float grassID = floor(vRand.w * grassPatches);
                    vec2 uvgrass = vec2(grassID * grassPatchStep + vUv.x * grassPatchStep, vUv.y + 0.015);
                    vec4 grassPatch = texture2D(map, uvgrass);

                    diffuseColor.a = pow(grassPatch.a, 5.0);

                    if (diffuseColor.a < 0.01) discard;

                    float shadowMult = _shadow0;

                    float rampID = 58.0 + step(0.8, fract(vRand.x + vRand.y));
                    diffuseSpecular = texture2D(tRamp, vec2(_shadow0, getRamp(rampID))).rgb;
                    diffuseSpecular *= fit(vUv.y, 0.0, 0.75, 1.0, 1.25);
                #elif defined(IS_CHARACTER)
                    if (vColorInfo.y < 0.01) {
                        float rampY = getRamp(vColorInfo.r);
                        diffuseSpecular = texture2D(tRamp, vec2(rampX, rampY)).rgb;
                    } else if (vColorInfo.y < 1.01) {
                        float rampY = getRamp(79.0 + clamp(floor(vSeed), 0.0, 3.0));
                        diffuseSpecular = texture2D(tRamp, vec2(rampX, rampY)).rgb;
                    } else {
                        vec3 cc_color = vec3(0.0);
                        cc_color.x = fract(vSeed);
                        cc_color.y = 0.4;

                        const float ss_step = 0.3;
                        cc_color.z = 0.2 + floor(rampX * 2.99) * ss_step;
                        diffuseSpecular = hsv2rgb(cc_color);
                    }
                #elif defined(GOSSIP)
                    float rampY = getRamp(vColorInfo.r);
                    vec3 col = texture2D(tRamp, vec2(rampX, rampY)).rgb;

                    if (vColorInfo.y < 0.01) {
                        float mask = texture2D(map, vUv).r;
                        diffuseSpecular = mix(texture2D(tRamp, vec2(mask, getRamp(89.0))).rgb, col, fit(mask, 0.7, 0.68, 1.0, 0.0));
                    } else {
                        diffuseSpecular = col;
                    }
                #else
                    float rampY = getRamp(vColorInfo.r);
                    diffuseSpecular = texture2D(tRamp, vec2(rampX, rampY)).rgb;
                #endif
            #endif
        #endif

        #ifdef RECEIVE_SHADOW_CLOUDS
            ${cloudsChunk}
            diffuseSpecular *= fit(cloudsMult, 0.0, 1.0, 0.7, 1.0);
        #endif

        vec3 outgoingLight = diffuseSpecular + totalEmissiveRadiance;
        float lenCam = length(-vViewPosition);

        addFog(outgoingLight, lenCam);

        gl_FragColor = vec4(outgoingLight, diffuseColor.a);

        #ifdef FADE_AWAY
            gl_FragColor.a *= smoothstep(FADE_AWAY, FADE_AWAY - 5.0, length(lenCam));
        #endif

        #include <encodings_fragment>
    }
`;

export const phongUniforms = UniformsUtils.merge([
  UniformsLib.common,
  UniformsLib.lights,
  {
    emissive: { value: new Color(0) },
    specular: { value: new Color(1118481) },
    shininess: { value: 30 },
    tRamp: { value: null },
    tCloudsTop: { value: null },
    csmMap: { value: null },
    csmMatrix: { value: new Matrix4() },
    csmOptions: { value: new Vector4() },
    csmBiases: { value: new Vector2(0.07, 1e-6) },
    csmTarget: { value: new Vector3() },
  },
]);

export function depthCharsMaterial(): MeshDepthMaterial & { ignore?: boolean } {
  const mat = new MeshDepthMaterial({ depthPacking: RGBADepthPacking }) as MeshDepthMaterial & {
    ignore?: boolean;
  };
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace(
      '#include <skinning_pars_vertex>',
      `
            #ifdef USE_SKINNING
                attribute int instanceID;

                uniform mat4 bindMatrix;
                uniform mat4 bindMatrixInverse;
                uniform sampler2D boneTexture;
                uniform int boneTextureSize;

                mat4 getBoneMatrix(const in float i) {
                    int x = int(i) * 4;
                    vec4 v1 = texelFetch(boneTexture, ivec2(x, instanceID), 0);
                    vec4 v2 = texelFetch(boneTexture, ivec2(x + 1, instanceID), 0);
                    vec4 v3 = texelFetch(boneTexture, ivec2(x + 2, instanceID), 0);
                    vec4 v4 = texelFetch(boneTexture, ivec2(x + 3, instanceID), 0);
                    mat4 bone = mat4(v1, v2, v3, v4);
                    return bone;
                }
            #endif
        `
    );
  };
  mat.ignore = true;
  return mat;
}

export interface PhongMaterialOptions {
  isCharacters?: boolean;
  isTerrain?: boolean;
  isInfTerrain?: boolean;
  isTree?: boolean;
  isBush?: boolean;
  isLightPost?: boolean;
  isWires?: boolean;
  isRock?: boolean;
  isPalmTree?: boolean;
  isHouse?: boolean;
  isHouse2?: boolean;
  isWarehouse?: boolean;
  isMachine?: boolean;
  isGrass?: boolean;
  isParasol?: boolean;
  isCastles?: boolean;
  isBlocker?: boolean;
  isUFO?: boolean;
  isAlien?: boolean;
  isSign?: boolean;
  isCats?: boolean;
  isSloth?: boolean;
  isGossip?: boolean;
}

export function phongMaterial(
  options: PhongMaterialOptions = {}
): ShaderMaterial & { ignore?: boolean } {
  const defines: Record<string, unknown> = {};
  const mat = new ShaderMaterial({
    defines,
    uniformsGroups: [threeutils.globalUBO],
    uniforms: UniformsUtils.clone(phongUniforms),
    vertexShader: phongVertexShader,
    fragmentShader: phongFragmentShader,
    lights: true,
  }) as ShaderMaterial & { ignore?: boolean };

  defines.RECEIVE_SHADOW_CLOUDS = 1;
  defines.USE_RAMP = 1;
  mat.uniforms.tCloudsTop.value = textureLoader.load('clouds_top.ktx2', 'repeat');
  void (async () => {
    await globalEngine.initialSceneLoaded;
    textureLoader.loadProgressive(
      'clouds_top-highq.ktx2',
      mat.uniforms.tCloudsTop as unknown as Record<string, unknown>,
      'value'
    );
  })();

  if (options.isCharacters) {
    defines.IS_CHARACTER = 1;
    mat.shadowSide = FrontSide;
  }

  if (options.isTerrain || options.isInfTerrain) {
    if (options.isInfTerrain) {
      defines.IS_INF_TERRAIN = 1;
    } else {
      defines.IS_TERRAIN = 1;
    }
    defines.USE_UV = true;
    defines.USE_MAP = true;
    mat.uniforms.map.value = textureLoader.load('terrain-road-highq.png', 'colordata');
    mat.uniforms.tMasks = { value: textureLoader.load('masks.ktx2') };
    mat.uniforms.tTerrNoises = { value: textureLoader.load('terrain-noises-highq.png', 'repeat') };
    mat.uniforms.tTerrDetails = { value: textureLoader.load('terrain-details-highq.png', 'repeat') };
    mat.uniforms.grassColor1 = { value: new Color('#558f6e') };
    mat.uniforms.grassColor2 = { value: new Color('#9bc2a4') };
    if (options.isTerrain) {
      void (async () => {
        await globalEngine.initialSceneLoaded;
        textureLoader.loadProgressive(
          'masks.png',
          mat.uniforms.tMasks as unknown as Record<string, unknown>,
          'value'
        );
      })();
    }
  }

  if (options.isTree) {
    defines.SHAKE = 1;
    mat.shadowSide = FrontSide;
  }

  if (options.isBush) {
    defines.SHAKE = 1;
    mat.shadowSide = FrontSide;
  }

  if (options.isLightPost) {
    defines.USE_RAMP = 1;
  }

  if (options.isWires) {
    defines.SHAKE = 1;
    defines.LIGHTWIRES = 1;
    mat.side = DoubleSide;
  }

  if (options.isRock) {
    mat.shadowSide = FrontSide;
  }

  if (options.isPalmTree) {
    mat.shadowSide = FrontSide;
    mat.side = DoubleSide;
    defines.SHAKE = 1;
  }

  if (options.isHouse2 || options.isCastles) {
    mat.shadowSide = FrontSide;
  }

  if (options.isGrass) {
    mat.side = FrontSide;
    mat.transparent = true;
    mat.uniforms.map.value = textureLoader.load('grass-patches-highq.ktx2', 'colordata');
    mat.uniforms.charPos = { value: new Vector3() };
    mat.uniforms.charSpeed = { value: 0 };
    defines.GRASS = 1;
    defines.REACT_CHARACTER = 1;
    defines.PLANE_FACE_CHARACTER = 1;
    defines.FADE_AWAY = '60.0';
    defines.RANDOM_ATTRIB = 1;
    defines.USE_UV = 1;
    defines.USE_MAP = 1;
  }

  if (options.isUFO) {
    mat.side = FrontSide;
  }

  if (options.isAlien || options.isCats || options.isSloth) {
    mat.shadowSide = FrontSide;
  }

  if (options.isGossip) {
    defines.GOSSIP = 1;
    defines.USE_UV = 1;
    defines.USE_MAP = 1;
    defines.IS_INTERIOR = 1;
    mat.uniforms.map.value = textureLoader.load('gossip.ktx2');
  }

  if (defines.USE_RAMP) {
    mat.uniforms.tRamp.value = textureLoader.load('ramps.png', 'srgb-colordata');
  }

  mat.ignore = true;
  return mat;
}

export class BaseShaderMaterial extends ShaderMaterial {
  constructor() {
    super({
      uniformsGroups: [threeutils.globalUBO],
      uniforms: {
        tScene: { value: null },
        tLUT: { value: textureLoader.load('lut.CUBE_1.LUT.ktx2', 'luttetrahedral') },
        uLUTSize: { value: 1 },
        uLUTIntensity: { value: 1 },
        uOverlayColor: { value: new Color('#FFF9EE') },
        uOverlayTransition: { value: 0 },
      },
      vertexShader: `
                varying vec2 vUv;

                void main() {
                    vUv = uv;
                    gl_Position = vec4(position, 1.0);
                }
            `,
      fragmentShader: `
                ${globalUBO}
                ${lut}

                uniform sampler2D tScene;
                uniform sampler3D tLUT;
                uniform float uLUTSize;
                uniform float uLUTIntensity;
                uniform vec3 uOverlayColor;
                uniform float uOverlayTransition;

                varying vec2 vUv;

                void main() {
                    vec4 scene = texture2D(tScene, vUv);

                    // 3D lut
                    vec3 col = apply3DLUTTetrahedral(scene.rgb, tLUT, uLUTSize, uLUTIntensity);

                    // white transition
                    vec3 color = mix(col, uOverlayColor, uOverlayTransition * 0.9);

                    gl_FragColor = vec4(color, 1.0);
                }
            `,
      depthTest: false,
      depthWrite: false,
    });

    setTimeout(async () => {
      const tex = this.uniforms.tLUT.value as LoadableTexture;
      await tex._loaded;
      this.uniforms.uLUTSize.value = (tex.image as { width: number }).width;
    }, 0);
  }
}

export class IntroShaderMaterial extends ShaderMaterial {
  constructor() {
    super({
      uniformsGroups: [threeutils.globalUBO],
      uniforms: {
        tScene: { value: null },
        tLUT: { value: textureLoader.load('lut.CUBE_1.LUT.ktx2', 'luttetrahedral') },
        uLUTSize: { value: 1 },
        uLUTIntensity: { value: 1 },
        tIntro: { value: textureLoader.load('transition-intro.jpg') },
        uInitialColor: { value: new Color('#FFFDF8') },
        uTransition: { value: 0 },
      },
      vertexShader: `
                varying vec2 vUv;

                void main() {
                    vUv = uv;
                    gl_Position = vec4(position, 1.0);
                }
            `,
      fragmentShader: `
                ${globalUBO}
                ${falloff}
                ${transformUV}
                ${lut}

                uniform sampler2D tScene;
                uniform sampler3D tLUT;
                uniform float uLUTSize;
                uniform float uLUTIntensity;
                uniform sampler2D tIntro;
                uniform vec3 uInitialColor;
                uniform float uTransition;

                varying vec2 vUv;

                void main() {
                    vec4 scene = texture2D(tScene, vUv);

                    // 3D lut
                    vec3 color = apply3DLUTTetrahedral(scene.rgb, tLUT, uLUTSize, uLUTIntensity);

                    vec2 uvIntro = vUv - 0.5;
                    uvIntro *= resolution / max(resolution.x, resolution.y);
                    uvIntro += 0.5;

                    uvIntro = scaleUV(uvIntro, 1.0 + 1.0 * uTransition);

                    float t = 1.0 - texture2D(tIntro, uvIntro).r;
                    vec3 col = mix(uInitialColor, color, falloffsmooth(t, 0.0, 1.0, 0.001, uTransition));

                    gl_FragColor = vec4(col, 1.0);
                }
            `,
      depthTest: false,
      depthWrite: false,
    });

    setTimeout(async () => {
      const tex = this.uniforms.tLUT.value as LoadableTexture;
      await tex._loaded;
      this.uniforms.uLUTSize.value = (tex.image as { width: number }).width;
    }, 0);
  }
}
