export const globalUBO = `uniform Global{vec2 resolution;float time;float dtRatio;};`;

export const blendmodes = `float blendAdd(in float base,in float blend){return min(base+blend,1.);}
vec3 blendAdd(in vec3 base,in vec3 blend){return min(base+blend,vec3(1.));}
vec3 blendAdd(in vec3 base,in vec3 blend,float opacity){return(blendAdd(base,blend)*opacity+base*(1.-opacity));}
float blendAverage(in float base,in float blend){return(base+blend)*.5;}
vec3 blendAverage(in vec3 base,in vec3 blend){return(base+blend)*.5;}
vec3 blendAverage(in vec3 base,in vec3 blend,float opacity){return(blendAverage(base,blend)*opacity+base*(1.-opacity));}
float blendColorBurn(in float base,in float blend){return(blend==0.)? blend: max((1.-((1.-base)/blend)),0.);}
vec3 blendColorBurn(in vec3 base,in vec3 blend){return vec3(blendColorBurn(base.r,blend.r),blendColorBurn(base.g,blend.g),blendColorBurn(base.b,blend.b));}
vec3 blendColorBurn(in vec3 base,in vec3 blend,in float opacity){return(blendColorBurn(base,blend)*opacity+base*(1.-opacity));}
float blendColorDodge(in float base,in float blend){return(blend==1.)? blend: min(base/(1.-blend),1.);}
vec3 blendColorDodge(in vec3 base,in vec3 blend){return vec3(blendColorDodge(base.r,blend.r),blendColorDodge(base.g,blend.g),blendColorDodge(base.b,blend.b));}
vec3 blendColorDodge(in vec3 base,in vec3 blend,in float opacity){return(blendColorDodge(base,blend)*opacity+base*(1.-opacity));}
float blendDarken(in float base,in float blend){return min(blend,base);}
vec3 blendDarken(in vec3 base,in vec3 blend){return vec3(blendDarken(base.r,blend.r),blendDarken(base.g,blend.g),blendDarken(base.b,blend.b));}
vec3 blendDarken(in vec3 base,in vec3 blend,in float opacity){return(blendDarken(base,blend)*opacity+base*(1.-opacity));}
float blendDifference(in float base,in float blend){return abs(base-blend);}
vec3 blendDifference(in vec3 base,in vec3 blend){return abs(base-blend);}
vec3 blendDifference(in vec3 base,in vec3 blend,in float opacity){return(blendDifference(base,blend)*opacity+base*(1.-opacity));}
float blendExclusion(in float base,in float blend){return base+blend-2.*base*blend;}
vec3 blendExclusion(in vec3 base,in vec3 blend){return base+blend-2.*base*blend;}
vec3 blendExclusion(in vec3 base,in vec3 blend,in float opacity){return(blendExclusion(base,blend)*opacity+base*(1.-opacity));}
float blendVividLight(in float base,in float blend){return(blend<.5)? blendColorBurn(base,(2.*blend)): blendColorDodge(base,(2.*(blend-.5)));}
vec3 blendVividLight(in vec3 base,in vec3 blend){return vec3(blendVividLight(base.r,blend.r),blendVividLight(base.g,blend.g),blendVividLight(base.b,blend.b));}
vec3 blendVividLight(in vec3 base,in vec3 blend,in float opacity){return(blendVividLight(base,blend)*opacity+base*(1.-opacity));}
float blendHardMix(in float base,in float blend){return(blendVividLight(base,blend)<.5)? 0.: 1.;}
vec3 blendHardMix(in vec3 base,in vec3 blend){return vec3(blendHardMix(base.r,blend.r),blendHardMix(base.g,blend.g),blendHardMix(base.b,blend.b));}
vec3 blendHardMix(in vec3 base,in vec3 blend,in float opacity){return(blendHardMix(base,blend)*opacity+base*(1.-opacity));}
float blendLighten(in float base,in float blend){return max(blend,base);}
vec3 blendLighten(in vec3 base,in vec3 blend){return vec3(blendLighten(base.r,blend.r),blendLighten(base.g,blend.g),blendLighten(base.b,blend.b));}
vec3 blendLighten(in vec3 base,in vec3 blend,in float opacity){return(blendLighten(base,blend)*opacity+base*(1.-opacity));}
float blendLinearBurn(in float base,in float blend){return max(base+blend-1.,0.);}
vec3 blendLinearBurn(in vec3 base,in vec3 blend){return max(base+blend-vec3(1.),vec3(0.));}
vec3 blendLinearBurn(in vec3 base,in vec3 blend,in float opacity){return(blendLinearBurn(base,blend)*opacity+base*(1.-opacity));}
float blendLinearDodge(in float base,in float blend){return min(base+blend,1.);}
vec3 blendLinearDodge(in vec3 base,in vec3 blend){return min(base+blend,vec3(1.));}
vec3 blendLinearDodge(in vec3 base,in vec3 blend,in float opacity){return(blendLinearDodge(base,blend)*opacity+base*(1.-opacity));}
float blendLinearLight(in float base,in float blend){return blend<.5? blendLinearBurn(base,(2.*blend)): blendLinearDodge(base,(2.*(blend-.5)));}
vec3 blendLinearLight(in vec3 base,in vec3 blend){return vec3(blendLinearLight(base.r,blend.r),blendLinearLight(base.g,blend.g),blendLinearLight(base.b,blend.b));}
vec3 blendLinearLight(in vec3 base,in vec3 blend,in float opacity){return(blendLinearLight(base,blend)*opacity+base*(1.-opacity));}
float blendMultiply(in float base,in float blend){return base*blend;}
vec3 blendMultiply(in vec3 base,in vec3 blend){return base*blend;}
vec3 blendMultiply(in vec3 base,in vec3 blend,float opacity){return(blendMultiply(base,blend)*opacity+base*(1.-opacity));}
float blendNegation(in float base,in float blend){return 1.-abs(1.-base-blend);}
vec3 blendNegation(in vec3 base,in vec3 blend){return vec3(1.)-abs(vec3(1.)-base-blend);}
vec3 blendNegation(in vec3 base,in vec3 blend,in float opacity){return(blendNegation(base,blend)*opacity+base*(1.-opacity));}
float blendOverlay(in float base,in float blend){return(base<.5)?(2.*base*blend):(1.-2.*(1.-base)*(1.-blend));}
vec3 blendOverlay(in vec3 base,in vec3 blend){return vec3(blendOverlay(base.r,blend.r),blendOverlay(base.g,blend.g),blendOverlay(base.b,blend.b));}
vec3 blendOverlay(in vec3 base,in vec3 blend,in float opacity){return(blendOverlay(base,blend)*opacity+base*(1.-opacity));}
float blendHardLight(in float base,in float blend){return blendOverlay(blend,base);}
vec3 blendHardLight(in vec3 base,in vec3 blend){return blendOverlay(blend,base);}
vec3 blendHardLight(in vec3 base,in vec3 blend,in float opacity){return(blendHardLight(base,blend)*opacity+base*(1.-opacity));}
float blendPhoenix(in float base,in float blend){return min(base,blend)-max(base,blend)+1.;}
vec3 blendPhoenix(in vec3 base,in vec3 blend){return min(base,blend)-max(base,blend)+vec3(1.);}
vec3 blendPhoenix(in vec3 base,in vec3 blend,in float opacity){return(blendPhoenix(base,blend)*opacity+base*(1.-opacity));}
float blendPinLight(in float base,in float blend){return(blend<.5)? blendDarken(base,(2.*blend)): blendLighten(base,(2.*(blend-.5)));}
vec3 blendPinLight(in vec3 base,in vec3 blend){return vec3(blendPinLight(base.r,blend.r),blendPinLight(base.g,blend.g),blendPinLight(base.b,blend.b));}
vec3 blendPinLight(in vec3 base,in vec3 blend,in float opacity){return(blendPinLight(base,blend)*opacity+base*(1.-opacity));}
float blendReflect(in float base,in float blend){return(blend==1.)? blend : min(base*base/(1.-blend),1.);}
vec3 blendReflect(in vec3 base,in vec3 blend){return vec3(blendReflect(base.r,blend.r),blendReflect(base.g,blend.g),blendReflect(base.b,blend.b));}
vec3 blendReflect(in vec3 base,in vec3 blend,in float opacity){return(blendReflect(base,blend)*opacity+base*(1.-opacity));}
float blendGlow(in float base,in float blend){return blendReflect(blend,base);}
vec3 blendGlow(in vec3 base,in vec3 blend){return blendReflect(blend,base);}
vec3 blendGlow(in vec3 base,in vec3 blend,in float opacity){return(blendGlow(base,blend)*opacity+base*(1.-opacity));}
float blendScreen(in float base,in float blend){return 1.-((1.-base)*(1.-blend));}
vec3 blendScreen(in vec3 base,in vec3 blend){return vec3(blendScreen(base.r,blend.r),blendScreen(base.g,blend.g),blendScreen(base.b,blend.b));}
vec3 blendScreen(in vec3 base,in vec3 blend,float opacity){return(blendScreen(base,blend)*opacity+base*(1.-opacity));}
float blendSoftLight(in float base,in float blend){return(blend<.5)?(2.*base*blend+base*base*(1.-2.*blend)):(sqrt(base)*(2.*blend-1.)+2.*base*(1.-blend));}
vec3 blendSoftLight(in vec3 base,in vec3 blend){return vec3(blendSoftLight(base.r,blend.r),blendSoftLight(base.g,blend.g),blendSoftLight(base.b,blend.b));}
vec4 blendSoftLight(in vec4 base,in vec4 blend){return vec4(blendSoftLight(base.r,blend.r),blendSoftLight(base.g,blend.g),blendSoftLight(base.b,blend.b),blendSoftLight(base.a,blend.a));}
vec3 blendSoftLight(in vec3 base,in vec3 blend,in float opacity){return(blendSoftLight(base,blend)*opacity+base*(1.-opacity));}
float blendSubtract(in float base,in float blend){return max(base+blend-1.,0.);}
vec3 blendSubtract(in vec3 base,in vec3 blend){return max(base+blend-vec3(1.),vec3(0.));}
vec3 blendSubtract(in vec3 base,in vec3 blend,in float opacity){return(blendSubtract(base,blend)*opacity+base*(1.-opacity));}`;

export const falloff = `float linstep(float begin,float end,float t){return clamp((t-begin)/(end-begin),0.0,1.0);}
float falloff(float _input,float start,float end,float margin,float progress){float p=mix(start-margin,end,progress);return linstep(p+margin,p,_input);}
float falloffsmooth(float _input,float start,float end,float margin,float progress){float p=mix(start-margin,end,progress);return smoothstep(p+margin,p,_input);}
float falloff(vec2 _input,vec2 start,vec2 dir,float margin,float dist){vec2 d=normalize(dir);return linstep(0.0,-margin,dot(d,_input-start-d*dist));}
float falloffsmooth(vec2 _input,vec2 start,vec2 dir,float margin,float dist){vec2 d=normalize(dir);return smoothstep(0.0,-margin,dot(d,_input-start-d*dist));}
float falloff(vec3 _input,vec3 start,vec3 dir,float margin,float dist){vec3 d=normalize(dir);return linstep(0.0,-margin,dot(d,_input-start-d*dist));}
float falloffsmooth(vec3 _input,vec3 start,vec3 dir,float margin,float dist){vec3 d=normalize(dir);return smoothstep(0.0,-margin,dot(d,_input-start-d*dist));}`;

export const linearstep = `float linearstep(float begin,float end,float t){return clamp((t-begin)/(end-begin),0.0,1.0);}`;

export const fit = `float efit(float x,float a1,float a2,float b1,float b2){return b1+((x-a1)*(b2-b1))/(a2-a1);}
float fit(float x,float a1,float a2,float b1,float b2){return clamp(efit(x,a1,a2,b1,b2),min(b1,b2),max(b1,b2));}
float fit01(float x,float a1,float a2){return fit(x,0.0,1.0,a1,a2);}
float fit10(float x,float a1,float a2){return fit(x,1.0,0.0,a1,a2);}
float fit11(float x,float a1,float a2){return fit(x,-1.0,1.0,a1,a2);}
vec3 efit(vec3 x,vec3 a1,vec3 a2,vec3 b1,vec3 b2){return b1+((x-a1)*(b2-b1))/(a2-a1);}
vec3 fit(vec3 x,vec3 a1,vec3 a2,vec3 b1,vec3 b2){return clamp(efit(x,a1,a2,b1,b2),min(b1,b2),max(b1,b2));}
vec3 fit01(vec3 x,vec3 a1,vec3 a2){return fit(x,vec3(0.0),vec3(1.0),a1,a2);}
vec3 fit10(vec3 x,vec3 a1,vec3 a2){return fit(x,vec3(1.0),vec3(0.0),a1,a2);}
vec3 fit11(vec3 x,vec3 a1,vec3 a2){return fit(x,vec3(-1.0),vec3(1.0),a1,a2);}`;

export const sinenoise = `
#define sinlayer(frX, frY, frZ) val += sin(dot(p, vec3(frX, frY, frZ)));
float sinenoise1(vec3 p){float val=0.0;sinlayer(1.5,3.4598,1.234);sinlayer(3.12,-3.234,4.221);sinlayer(0.355,2.3,-1.375);sinlayer(-0.156,-3.34,-0.4566);sinlayer(-4.1235,-0.485,-1.45);sinlayer(2.54,-0.879,-2.123);return val/6.0;}`;

export const colorutils = `float luma(float color){return color;}
float luma(vec3 color){return dot(color,vec3(0.299,0.587,0.114));}
float luma(vec4 color){return dot(color.rgb,vec3(0.299,0.587,0.114));}
vec3 rgb2hsv(vec3 c){vec4 K=vec4(0.0,-1.0/3.0,2.0/3.0,-1.0);vec4 p=mix(vec4(c.bg,K.wz),vec4(c.gb,K.xy),step(c.b,c.g));vec4 q=mix(vec4(p.xyw,c.r),vec4(c.r,p.yzx),step(p.x,c.r));float d=q.x-min(q.w,q.y);float e=1.0e-10;return vec3(abs(q.z+(q.w-q.y)/(6.*d+e)),d/(q.x+e),q.x);}
vec4 rgb2hsv(vec4 c){return vec4(rgb2hsv(c.rgb),c.a);}
vec3 hsv2rgb(vec3 c){vec3 rgb=clamp(abs(mod(c.x*6.+vec3(0.,4.,2.),6.)-3.)-1.,0.,1.);return c.z*mix(vec3(1.),rgb,c.y);}
vec4 hsv2rgb(vec4 c){return vec4(hsv2rgb(c.rgb),c.a);}
vec4 rgbshift(sampler2D tex,vec2 uv,float angle,float amount){vec2 offset=amount*vec2(cos(angle),sin(angle));vec4 cr=texture2D(tex,uv+offset);vec4 cga=texture2D(tex,uv);vec4 cb=texture2D(tex,uv-offset);return vec4(cr.r,cga.g,cb.b,cga.a);}
vec3 colorpalette(float t,vec3 a,vec3 b,vec3 c,vec3 d){return a+b*cos(6.28318*(c*t+d));}
vec4 colorpalette(float t,vec4 a,vec4 b,vec4 c,vec4 d){return a+b*cos(6.28318*(c*t+d));}
float brightnessContrast(float color,float brightness,float contrast){return(color-0.5)*contrast+0.5+brightness;}
vec3 brightnessContrast(vec3 color,float brightness,float contrast){return(color-0.5)*contrast+0.5+brightness;}
vec4 brightnessContrast(vec4 color,float brightness,float contrast){return vec4(brightnessContrast(color.rgb,brightness,contrast),color.a);}
vec3 saturation(vec3 color,float adjustment){const vec3 W=vec3(0.2125,0.7154,0.0721);vec3 intensity=vec3(dot(color,W));return mix(intensity,color,adjustment);}
vec4 saturation(vec4 color,float adjustment){return vec4(saturation(color.rgb,adjustment),color.a);}
vec3 vibrance(vec3 color,float v){float average=(color.r+color.g+color.b)/3.0;float mx=max(color.r,max(color.g,color.b));float amt=(mx-average)*(-v*3.0);return mix(color.rgb,vec3(mx),amt);}
vec4 vibrance(vec4 color,float v){return vec4(vibrance(color.rgb,v),color.a);}`;

export const eases = `
#ifndef PI
#define PI 3.141592653589793
#endif
#ifndef HALF_PI
#define HALF_PI 1.5707963267948966
#endif
float backIn(float t){return pow(t,3.)-t*sin(t*PI);}
float backOut(float t){return 1.0-backIn(1.0-t);}
float backInOut(float t){float f=t<0.5? 2.0*t: 1.0-(2.0*t-1.0);float g=backIn(f);return t<0.5? 0.5*g: 0.5*(1.0-g)+0.5;}
float bounceOut(float t){const float a=4.0/11.0;const float b=8.0/11.0;const float c=9.0/10.0;const float ca=4356.0/361.0;const float cb=35442.0/1805.0;const float cc=16061.0/1805.0;float t2=t*t;return t<a? 7.5625*t2: t<b? 9.075*t2-9.9*t+3.4: t<c? ca*t2-cb*t+cc: 10.8*t*t-20.52*t+10.72;}
float bounceIn(float t){return 1.0-bounceOut(1.0-t);}
float bounceInOut(float t){return t<0.5? 0.5*(1.0-bounceOut(1.0-t*2.0)): 0.5*bounceOut(t*2.0-1.0)+0.5;}
float circularIn(float t){return 1.0-sqrt(1.0-t*t);}
float circularOut(float t){return sqrt((2.0-t)*t);}
float circularInOut(float t){return t<0.5? 0.5*(1.0-sqrt(1.0-4.0*t*t)): 0.5*(sqrt((3.0-2.0*t)*(2.0*t-1.0))+1.0);}
float cubicIn(float t){return t*t*t;}
float cubicOut(float t){float f=t-1.0;return f*f*f+1.0;}
float cubicInOut(float t){return t<0.5? 4.0*t*t*t: 0.5*-pow(2.0-2.0*t,3.0)+1.0;}
float elasticIn(float t){return sin(13.0*t*HALF_PI)*pow(2.0,10.0*(t-1.0));}
float elasticOut(float t){return sin(-13.0*(t+1.0)*HALF_PI)*pow(2.0,-10.0*t)+1.0;}
float elasticInOut(float t){return t<0.5? 0.5*sin(+13.0*HALF_PI*2.0*t)*pow(2.0,10.0*(2.0*t-1.0)): 0.5*sin(-13.0*HALF_PI*((2.0*t-1.0)+1.0))*pow(2.0,-10.0*(2.0*t-1.0))+1.0;}
float expoIn(float t){return t==0.0 ? t : pow(2.0,10.0*(t-1.0));}
float expoOut(float t){return t==1.0 ? t : 1.0-pow(2.0,-10.0*t);}
float expoInOut(float t){return t==0.0||t==1.0? t: t<0.5?+0.5*pow(2.0,(20.0*t)-10.0):-0.5*pow(2.0,10.0-(t*20.0))+1.0;}
float linear(float t){return t;}
float quadraticIn(float t){return t*t;}
float quadraticOut(float t){return-t*(t-2.0);}
float quadraticInOut(float t){float p=2.0*t*t;return t<0.5 ? p :-p+(4.0*t)-1.0;}
float quarticIn(float t){return pow(t,4.0);}
float quarticOut(float t){return pow(1.0-t,3.0)*(t-1.0)+1.0;}
float quarticInOut(float t){return t<0.5?+8.0*pow(t,4.0):-8.0*pow(1.0-t,4.0)+1.0;}
float quinticIn(float t){return pow(t,5.0);}
float quinticOut(float t){return 1.0-pow(1.0-t,5.0);}
float quinticInOut(float t){return t<0.5?+16.0*pow(t,5.0):-0.5*pow(2.0-2.0*t,5.0)+1.0;}
float sineIn(float t){return sin((t-1.0)*HALF_PI)+1.0;}
float sineOut(float t){return sin(t*HALF_PI);}
float sineInOut(float t){return-0.5*(cos(PI*t)-1.0);}
#define power0(t) linear(t)
#define power1In(t) quadraticIn(t)
#define power1Out(t) quadraticOut(t)
#define power1InOut(t) quadraticInOut(t)
#define power2In(t) cubicIn(t)
#define power2Out(t) cubicOut(t)
#define power2InOut(t) cubicInOut(t)
#define power3In(t) quarticIn(t)
#define power3Out(t) quarticOut(t)
#define power3InOut(t) quarticInOut(t)
#define power4In(t) quinticIn(t)
#define power4Out(t) quinticOut(t)
#define power4InOut(t) quinticInOut(t)
`;

export const flowmap = `vec4 applyFlowmap(sampler2D tex,vec2 uvtex,sampler2D flowmap,vec2 uvflow,float speed,vec2 displacement){vec3 flow=texture2D(flowmap,uvflow).rgb;vec2 disp=(flow.rg*2.0-1.0)*vec2(-1.0,1.0)*displacement;float t=time*speed+flow.b;float disp1=fract(t);float disp2=fract(t+0.5);vec4 t1=texture2D(tex,uvtex-disp*disp1);vec4 t2=texture2D(tex,uvtex-disp*disp2);return mix(t1,t2,power2InOut(abs(disp1*2.0-1.0)));}`;

export const perturbnormal = `vec3 perturbNormal(vec3 eye_pos,vec3 surf_norm,sampler2D tNormal,vec2 uv,float intensity,float faceDirection){vec3 q0=vec3(dFdx(eye_pos.x),dFdx(eye_pos.y),dFdx(eye_pos.z));vec3 q1=vec3(dFdy(eye_pos.x),dFdy(eye_pos.y),dFdy(eye_pos.z));vec2 st0=dFdx(uv.st);vec2 st1=dFdy(uv.st);vec3 N=normalize(surf_norm);vec3 q1perp=cross(q1,N);vec3 q0perp=cross(N,q0);vec3 T=q1perp*st0.x+q0perp*st1.x;vec3 B=q1perp*st0.y+q0perp*st1.y;float det=max(dot(T,T),dot(B,B));float scale=(det==0.0)? 0.0 : faceDirection*inversesqrt(det)*intensity;vec3 mapN=texture2D(tNormal,uv).rgb*2.0-1.0;return normalize(T*(mapN.x*scale)+B*(mapN.y*scale)+N*mapN.z);}`;

export const fresnel = `float fresnel(vec3 viewNormal,vec3 viewPos,float power){vec3 normal=normalize(viewNormal);vec3 dir=normalize(-viewPos);return pow(1.0-max(0.0,dot(dir,normal)),power);}`;

export const rotate = `mat3 rotateX(float angle){float s=sin(angle);float c=cos(angle);return mat3(1.0,0.0,0.0,0.0,c,s,0.0,-s,c);}
mat3 rotateY(float angle){float c=cos(angle);float s=sin(angle);return mat3(c,0.0,-s,0.0,1.0,0.0,s,0.0,c);}
mat3 rotateZ(float angle){float c=cos(angle);float s=sin(angle);return mat3(c,s,0.0,-s,c,0.0,0.0,0.0,1.0);}
mat4 rotation3D(vec3 axis,float angle){axis=normalize(axis);float s=sin(angle);float c=cos(angle);float oc=1.0-c;return mat4(oc*axis.x*axis.x+c,oc*axis.x*axis.y-axis.z*s,oc*axis.z*axis.x+axis.y*s,0.0,oc*axis.x*axis.y+axis.z*s,oc*axis.y*axis.y+c,oc*axis.y*axis.z-axis.x*s,0.0,oc*axis.z*axis.x-axis.y*s,oc*axis.y*axis.z+axis.x*s,oc*axis.z*axis.z+c,0.0,0.0,0.0,0.0,1.0);}
vec3 rotate3D(vec3 v,vec3 axis,float angle){mat4 m=rotation3D(axis,angle);return(m*vec4(v,1.0)).xyz;}
vec4 quat(vec3 axis,float angle){float halfAngle=angle/2.0;float s=sin(halfAngle);vec4 q=vec4(axis.x*s,axis.y*s,axis.z*s,cos(halfAngle));return q;}
vec3 applyQuat(vec4 quat,vec3 vec){return vec+2.0*cross(cross(vec,quat.xyz)+quat.w*vec,quat.xyz);}`;

export const vertexanimation = `attribute float vposition;uniform float time;uniform vec4 uAnimInfo;
vec3 getAnimData(sampler2D map,float timeOffset){float t=mod((time+timeOffset)*uAnimInfo.x,uAnimInfo.y);float base=floor(t);float next=mod(floor(t+1.0),uAnimInfo.y);float weight=t-base;float p1=(base*uAnimInfo.z+vposition)/uAnimInfo.w;float p2=(next*uAnimInfo.z+vposition)/uAnimInfo.w;vec3 f1=texture2D(map,vec2(fract(p1),floor(p1)/uAnimInfo.w)).rgb;vec3 f2=texture2D(map,vec2(fract(p2),floor(p2)/uAnimInfo.w)).rgb;return mix(f1,f2,weight);}`;

export const lut = `precision highp sampler3D;
vec3 LUTLinearTosRGB(in vec3 value){return mix(pow(value.rgb,vec3(0.41666))*1.055-vec3(0.055),value.rgb*12.92,vec3(lessThanEqual(value.rgb,vec3(0.0031308))));}
vec3 LUTsRGBToLinear(in vec3 value){return mix(pow(value.rgb*0.9478672986+vec3(0.0521327014),vec3(2.4)),value.rgb*0.0773993808,vec3(lessThanEqual(value.rgb,vec3(0.04045))));}
vec3 apply3DLUT(vec3 color,sampler3D lutTexture,float lutSize,float lutIntensity){float scale=(lutSize-1.0)/lutSize;float offset=1.0/(2.0*lutSize);vec3 col=LUTLinearTosRGB(color);vec3 rgb=col*scale+offset;vec4 lutColor=texture(lutTexture,rgb);return LUTsRGBToLinear(mix(col,lutColor.rgb,lutIntensity));}
vec3 apply3DLUTTetrahedral(vec3 color,sampler3D lutTexture,float lutSize,float lutIntensity){float scale=lutSize-1.0;float offset=0.0;float texelSize=1.0/lutSize;vec3 col=LUTLinearTosRGB(color);vec3 rgb=clamp(col,0.0,1.0)*scale+offset;vec3 p=floor(rgb);vec3 f=rgb-p;vec3 v1=(p+0.5)*texelSize;vec3 v4=(p+1.5)*texelSize;vec3 v2,v3;vec3 frac;if(f.r>=f.g){if(f.g>f.b){frac=f.rgb;v2=vec3(v4.x,v1.y,v1.z);v3=vec3(v4.x,v4.y,v1.z);}else if(f.r>=f.b){frac=f.rbg;v2=vec3(v4.x,v1.y,v1.z);v3=vec3(v4.x,v1.y,v4.z);}else{frac=f.brg;v2=vec3(v1.x,v1.y,v4.z);v3=vec3(v4.x,v1.y,v4.z);}}else{if(f.b>f.g){frac=f.bgr;v2=vec3(v1.x,v1.y,v4.z);v3=vec3(v1.x,v4.y,v4.z);}else if(f.r>=f.b){frac=f.grb;v2=vec3(v1.x,v4.y,v1.z);v3=vec3(v4.x,v4.y,v1.z);}else{frac=f.gbr;v2=vec3(v1.x,v4.y,v1.z);v3=vec3(v1.x,v4.y,v4.z);}}vec4 n1=texture(lutTexture,v1);vec4 n2=texture(lutTexture,v2);vec4 n3=texture(lutTexture,v3);vec4 n4=texture(lutTexture,v4);vec4 weights=vec4(1.0-frac.x,frac.x-frac.y,frac.y-frac.z,frac.z);vec4 result=weights*mat4(vec4(n1.r,n2.r,n3.r,n4.r),vec4(n1.g,n2.g,n3.g,n4.g),vec4(n1.b,n2.b,n3.b,n4.b),vec4(1.0));return LUTsRGBToLinear(mix(col,result.rgb,lutIntensity));}`;

export const transformUV = `vec2 rotateUV(vec2 uv,float rotation,vec2 mid){return vec2(cos(rotation)*(uv.x-mid.x)+sin(rotation)*(uv.y-mid.y)+mid.x,cos(rotation)*(uv.y-mid.y)-sin(rotation)*(uv.x-mid.x)+mid.y);}
vec2 rotateUV(vec2 uv,float rotation,float mid){return rotateUV(uv,rotation,vec2(mid));}
vec2 rotateUV(vec2 uv,float rotation){return rotateUV(uv,rotation,vec2(0.5));}
vec2 scaleUV(vec2 uv,float scale,vec2 mid){uv-=mid;uv*=1.0/scale;uv+=mid;return uv;}
vec2 scaleUV(vec2 uv,float scale,float mid){return scaleUV(uv,scale,vec2(mid));}
vec2 scaleUV(vec2 uv,float scale){return scaleUV(uv,scale,vec2(0.5));}`;

export const cloudsChunk = `
    vec2 cloudsUV1 = (wPos.xz * 0.003 + 31.232) + vec2(time * 0.0139 + 13.243, time * 0.02789 - 23.3) * 0.25;
    vec2 cloudsUV2 = wPos.xz * 0.003 - 65.1345 + vec2(time * -0.0123 + 113.82, time * 0.01525 - 34.234) * 0.25;
    float cloud_dither = rand(gl_FragCoord.xy) * 0.002;
    float cloudsMult1 = texture2D(tCloudsTop, cloudsUV1 + cloud_dither).r;
    float cloudsMult2 = texture2D(tCloudsTop, cloudsUV2 + cloud_dither).r;
    float cloudsMult = smoothstep(0.2, 0.9, cloudsMult1 * cloudsMult2);
`;

export const fogChunk = `
    void addFog(inout vec3 outcolor, float lenCam) {
        vec3 finalColor = rgb2hsv(outcolor);
        float fogDist = fit(lenCam, 55.0, 350.0, 0.0, 1.0);
        finalColor.b = mix(finalColor.b, 0.6, fogDist);
        finalColor.g = mix(finalColor.g, 0.3, fogDist);
        outcolor = hsv2rgb(finalColor);
    }
`;
