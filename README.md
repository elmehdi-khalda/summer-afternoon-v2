# Summer Afternoon v2

Live Production Deployment: [https://summer-afternoon-v2.vercel.app](https://summer-afternoon-v2.vercel.app)

---

## Project Overview

Summer Afternoon is an atmospheric 3D WebGL interactive world. The project was recorded directly from [https://summer-afternoon.vlucendo.com](https://summer-afternoon.vlucendo.com) using **Gravity browser** and re-created using **Google AI Studio (Gemini 4 Hydrogen)** into pure TypeScript and Three.js code.

Original Project Reference: [https://summer-afternoon.vlucendo.com](https://summer-afternoon.vlucendo.com)

Latest Updated Deployment: [https://summer-afternoon-v2.vercel.app](https://summer-afternoon-v2.vercel.app)

---

## Original Game & Artwork Attribution

Summer Afternoon was originally conceived and created by Vicente Lucendo. It is an artistic real-time WebGL exploration of a tranquil summer landscape featuring interactive characters, procedural sea and flora, flocking birds, secret areas, and responsive ambient audio.

---

## Visual Showcase

![Summer Afternoon Overview](docs/images/1.jpg)

---

## Technical Features

### Collision Physics & BVH Acceleration
- Spatial collision acceleration using Bounding Volume Hierarchy (BVH) computed in background Web Workers.
- Seamless mesh deserialization and dynamic non-indexed geometry resolution preventing runtime traversal exceptions.
- Accurate character capsule stepping and surface collision tracking.

### Interactive Environment & World Streaming
- Procedural terrain chunk streaming and dynamic level-of-detail (LOD) management.
- Dynamic sea simulation with depth-based foam and animated wave normal integration.
- Flocking bird agents and interactive hidden environmental triggers.

### Custom Shaders & Postprocessing
- Cel-shaded toon materials with custom light-ramp evaluation.
- CSM (Cascaded Shadow Maps) soft shadow transitions.
- Multi-pass postprocessing pipeline featuring depth-of-field, film grain, and color grading.

---

## Controls

### Desktop
- Movement: W, A, S, D / Arrow Keys
- Camera Look: Mouse Drag
- Jump: Spacebar
- Sprint: Shift

### Mobile / Touch Devices
- On-Screen Virtual Joystick: Directional navigation
- Touch Swipe: Camera rotation and perspective adjustment

---

## Getting Started

### Prerequisites
- Node.js 20.x or higher
- npm 10.x or higher

### Installation
```bash
git clone https://github.com/elmehdi-khalda/summer-afternoon-v2.git
cd summer-afternoon-v2
npm install
```

### Development Server
```bash
npm run dev
```

### Production Build
```bash
npm run build
```

Compiled assets are generated in the `dist/` directory, ready for production deployment.

---

## License

This project is licensed under the Apache 2.0 License.
