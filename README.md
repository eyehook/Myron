# Myron

A standalone WebXR vertex editor for Meta Quest 3. Edit a static triangle model with both hands and export a binary glTF file. All geometry, history and rendering stay in the browser.

## Start on a Mac

1. Install Node.js 22 or later and Meta Quest Developer Hub (or put Android platform-tools' adb on PATH). Enable developer mode on the Quest, connect by USB, unlock it and approve USB debugging.
2. Connect one authorized device and run `./start.sh` from the project directory in Terminal. The launcher follows QuestLab's startup pattern, sets `adb reverse tcp:8080 tcp:8080` and starts a Node HTTP server on 127.0.0.1. The launcher can also use the Node executable bundled with the ChatGPT desktop app.
3. Open **http://localhost:8080/** in Meta Quest Browser. Select **Enter VR**. The cube starts unselected, centered 100 cm along your initial viewing direction and 50 cm down toward the floor. The grid stays level. Fixed foveated rendering defaults to off on supported headsets. Press B to open the menu, point at a control and pull the trigger. Press B again to return to the model.
4. Keep the terminal open for file operations. Control-C stops the server. To remove forwarding manually, run `adb reverse --remove tcp:8080` with the same ADB executable. If startup fails, check USB authorization and whether another process is listening on 8080.

For a Mac preview use `node server.js` and open the same URL. The desktop page supports the menu and preview. Editing requires tracked controllers. Run `node --test` for automated checks. No npm installation, build, certificates, or internet access required.

## Controls

| Input | Action |
| --- | --- |
| Either trigger | Grab available vertices, select a mesh at the sphere center or press in empty space to deselect. Release to commit an edit. |
| Either grip | With a mesh selected, translate it. With no selection, move and rotate the workspace. |
| Both grips | With a mesh selected, scale it uniformly. With no selection, move, rotate and scale the workspace. |
| Each thumbstick up/down | Increase or decrease that hand's physical radius. |
| Right A / B | Toggle grid snapping / toggle menu at current view. |
| Left X / Y | Undo / redo across meshes. Disabled during grabs. |

The trigger checks the active mesh first. At one distinct position it grabs only the lowest available vertex ID. Move it away to separate coincident vertices. At multiple positions it grabs every available vertex in the sphere, including coincident ones. The mode and membership stay fixed until release. Selection compares positions to the first available vertex within a tolerance of 1e-7 mesh-local units (the optional tolerance in public/edit.js query). Snapping never joins IDs. Reimporting a GLB still uses the seam rules below.

With no available vertices, press inside a mesh’s local bounding box to activate it. The sphere center must be inside, even for thin or flat meshes. A box can include empty space between material primitives. Overlaps favor the nearest box center in world space, then the first mesh in menu order. A miss clears the selection, hides vertex markers and sets the Mesh slider to **None**. Activation updates the menu and markers without adding history. Release and press again to edit. Neither hand can switch meshes during a grab.

Cyan markers are free, yellow are grab candidates and coral are captured. Selection includes hidden vertices. The first hand owns a vertex until release. Sliding through nearby vertices never expands a grab. Enlarge the workspace for finer selection. Grips pause during edits. Tracking loss or opening the B-button menu ends a grab at its last valid pose. Release held controls before resuming. The B-button menu temporarily hides the workspace for clear pointing.

### Palm menu demo

Turn your left palm up with both controllers tracked. Touch a sphere with the **tip** of the right cone. Gold means the tip is inside. Pull the right trigger once to enter a submenu or run an action. Try **Menu A → Menu A1 → Action A1a**. Actions flash green, log an ID such as `test.a1a` in the browser console and leave the level open. The purple **Back** sphere returns one level. Turn your palm away to close. Reopening starts at the root.

The demo has no modeling commands. The B-button menu remains the editor menu. The palm menu waits for grabs and the B-button menu to finish. While it is visible the model stays in view and editor controller input is suspended. After dismissal, release held buttons and center deflected sticks before resuming. Losing a required pose closes the ring.

### Moving and scaling objects

Models load with no selection. Press the trigger inside a mesh’s bounds to select it, then hold either grip to translate it. Turning your wrist leaves the object orientation unchanged. With snapping on, each axis moves in whole grid increments from its starting offset.

Hold both grips and spread or bring your hands together to scale about the bounding box center. Moving the midpoint or turning the pair leaves the object in place. Snapping rounds the longest starting box dimension to the nearest grid increment and scales the other dimensions proportionally. For example, a 0.80 × 0.40 × 0.20 box stretched to 1.18 on its longest axis becomes 1.25 × 0.625 × 0.3125 at spacing 0.25.

Add or release a hand to switch between moving and scaling. Each switch establishes a fresh starting pose. Snapping waits for movement. Release both grips to finish one undoable edit. During a grip gesture, triggers cannot edit vertices or change the selection. To move the workspace, first release both grips and pull a trigger in empty space. Workspace gestures never enter history.

## Models and settings

- **Files** — Slide Model to choose Cube, Plane, Sphere, Cylinder or a server file. Place self-contained GLBs in `imports/`, refresh, select and press Import selected. Loading replaces the current model and clears history. Export first to keep changes. Export GLB writes the whole model to `exports/name_edited.glb`, then `name_edited_1.glb` and so on. The status shows the result. The server creates both directories. Model files are ignored by Git.
- **Mesh** — Choose **None** or select the active mesh by number and name. Switch between solid and wireframe, hide markers or adjust marker radius in millimetres.
- **Tools** — Set each sphere radius independently (5–200 mm by default). Limits and grid spacings live in public/view.js.
- **Grid** — Show any combination of XY, XZ and YZ. Set line spacing, half extent from the origin, opacity and major line interval. The outer line falls on the last whole increment. Snap works with the grid hidden. A single vertex snaps immediately to the nearest grid coordinate on each model axis, even if it started off grid. A group keeps its original spacing and offsets. Only the grab point’s displacement rounds to grid increments, with the same correction applied to every vertex. Rotation remains continuous.
- **Space** — Reset workspace fits the model in front of your current view in VR. Viewing changes and settings never enter undo history.

The application loads its modules locally. Once loaded, the editor and samples remain usable if USB disconnects. Refresh, file import, export and reloading the page require the server. GET /api/imports returns JSON. GET /api/imports/:filename and POST /api/exports/:filename transfer binary model/gltf-binary. Export requests are limited to 256 MiB. The server accepts only direct GLB names and uses exclusive file creation. It has no geometry processing or persistent sessions.

## Reusing the radial menu

`public/radial.js` needs Three.js and a browser canvas. `public/radial-demo.js` supplies the sample hierarchy. Pass an unscaled scene in the same reference space as the tracked poses. The host owns pose sampling and decides when to suspend other input.

```js
import {RadialMenu} from './radial.js'
import {testMenu} from './radial-demo.js'

const menu = new RadialMenu(scene, testMenu, id => console.log(id), {clearance: .09})
// On each XR frame, pass current Three.js Matrix4 poses or null for lost tracking.
const modal = menu.update(headPose, hands, allowed)
```

- `hands` is keyed by handedness. The anchor supplies `gripPose` from WebXR gripSpace. The pointer supplies `rayPose` from targetRaySpace and boolean `pressed`. Pass absolute poses in metres. Reuse matrices and the hands object. The optional fourth update argument is a monotonic timestamp in milliseconds.
- `update` returns the current `menu.open` flag. Passing false for `allowed` closes the ring. The host must sample both hands before processing editor input and suppress held controls on exit. Only a new trigger press inside a sphere activates it.
- Supply arrays of `{label, children}` or `{label, action}`. Back is generated automatically. `menu.setItems(items)` closes the menu and replaces the hierarchy. `menu.close()` resets navigation. Call `menu.dispose()` on teardown to release scene objects, materials, geometry and cached label textures.

Constructor overrides use the keys in `radialDefaults`.

| Options | Defaults and conventions |
| --- | --- |
| `offHand`, `mainHand`, `palm` | Left anchor, right pointer. Local +X points out of the left palm. For a mirrored right grip try [-1, 0, 0]. |
| `openAngle`, `closeAngle` | Open within 35° of world up and close beyond 70°. The gap prevents flicker. |
| `ringRadius`, `clearance`, `sphereRadius`, `backRadius` | 0.115, 0.09, 0.033 and 0.029 m. The bottom of the ring stays one sphere radius plus clearance above the grip. |
| `labelSize` | 0.014 m billboard height. Short labels work best. |
| `pointerLength`, `pointerRadius`, `pointerDirection` | 0.125 m, 0.012 m and local [0, 0, -1]. Only the tip participates in contact tests. |
| `normalColor`, `hoverColor`, `backColor`, `activeColor`, `pointerColor`, `flashMs` | Three.js colors for blue, gold, purple, green and ivory. Action feedback lasts 320 ms. |

The ring pivots around its bottom point so its center faces the headset. A low wrist tips the top away from you. Head rotation alone does not tilt the menu. It keeps its last yaw directly under the headset and falls back to vertical within one radius of the pivot. Ring spacing grows as needed for a 1 cm gap between adjacent spheres and the center button. Contact uses squared distance in ring coordinates. The closest center wins, with definition order breaking ties. Each centered label uses a cached canvas texture on a plane aimed from its sphere toward the headset position. Labels draw over the pointer. Pooled spheres share geometry and state materials. The menu and pointer draw over scene content in the existing render pass. They live outside the model and workspace.

## Geometry and limits

public/mesh.js stores stable vertex IDs, local positions, render attribute slots, adjacent faces and neighbors. A map of undirected edges links incident triangles. Each glTF mesh instance has its own cloned buffers. Primitives belonging to one mesh can share editable boundaries. Each indexed vertex starts independent. Only pairs of unambiguous, oppositely directed boundary edges with matching endpoints (rounded to 1e-7 local units) link split slots. Point contact, shared interior edges and ambiguous edge buckets do not trigger welding. This reconstructs common UV and hard seams. Perfectly matching separate open boundaries can still join, and inconsistent winding, floating-point discrepancies or non-manifold seams can leave cracks. Original authoring intent is unavailable in general.

Original normal direction groups per vertex define smoothing boundaries. Affected triangles supply area-weighted normals. Each group rotates its authored normal by the change from its initial geometric normal. This approximates custom normals under large deformations. UVs and material assignments stay in place. Dirty geometries refresh bounds and existing UV tangents. The exporter receives a clone of only the imported root with wireframe disabled. Workspace, grid, controllers and markers are outside this hierarchy. Three.js may restructure primitives, re-encode images and omit unsupported extension data. Only the default scene is edited. Use uncompressed static triangle GLBs with embedded resources. Animation, skins, morph targets, GPU instancing, external resources and Draco, Meshopt or KTX2 decoding are unsupported.

Object grips use tracked ray origins before the sphere offset. Translation converts displacement through the inverse workspace transform, applies grid rounding in model axes, then converts the result into parent coordinates. Scaling transforms the combined geometry bounds into a model-axis-aligned box once per phase. This enclosure can be larger than the exact geometry for rotated shapes. The starting center in parent space stays fixed by compensating for the scaled origin offset. Separations below 1 mm cannot start scaling. A box with no measurable extent cannot scale. Continuous shrinking stops at a smallest absolute local scale component of 1e-6 or its starting magnitude if smaller. Snapped sizes have a one-increment minimum.

History stores local position, quaternion and scale before and after an object grip. Material primitives share their imported node. Child nodes follow parent edits. Export retains node transforms without baking them into vertices. Object grips reuse local geometry bounds and skip vertex queries. Marker positions still update in world space to keep their physical size constant.

public/edit.js transforms original grab positions through mesh world matrices and stores only changed IDs and before/after positions per operation. public/input.js handles WebXR poses and buttons. public/view.js owns workspace grip transforms, grid and instanced markers. public/menu.js and public/files.js handle Tactile and GLB I/O.

Three.js r170 and selected addons are bundled in public/three with relative imports and their license. public/tactile is a direct copy of Tactile 0.1.30 src at 763d401. No sibling repository is required.

## Verification

Automated tests cover seams, disconnected contact, primitive boundaries, grip transitions, history, tracking loss, snapping and file isolation. A desktop Chrome round trip with embedded texture, nested transforms, multiple meshes and a transformed workspace was checked in Blender. On Quest, check both grips and independent trigger grabs, test a UV seam in wireframe, then inspect the exported GLB. Verify comfort with representative models. Selection and marker checks remain linear in active vertices. Only trigger presses without candidates scan mesh bounds, using reusable temporary vectors and a box. Bounds and tangent refreshes can dominate dense edits. Quest frame rate and practical mesh limits remain unmeasured.
