# Myron

A standalone WebXR vertex editor for Meta Quest 3. Edit a static triangle model with both hands and export a binary glTF file. All geometry, history and rendering stay in the browser.

## Start on a Mac

1. Install Node.js 22 or later and Meta Quest Developer Hub (or put Android platform-tools' adb on PATH). Enable developer mode on the Quest, connect by USB, unlock it and approve USB debugging.
2. Double-click **Start-VR.command** or run `./Start-VR.command`. Connect one authorized device. The launcher follows QuestLab's startup pattern, sets `adb reverse tcp:8080 tcp:8080` and starts a Node HTTP server on 127.0.0.1. The launcher can also use the Node executable bundled with the ChatGPT desktop app.
3. Open **http://localhost:8080/** in Meta Quest Browser. Select **Enter VR**. A cube starts in front of you at standing height. Press B to open the menu, point at a control and pull the trigger. Press B again to return to the model.
4. Keep the terminal open for file operations. Control-C stops the server. To remove forwarding manually, run `adb reverse --remove tcp:8080` with the same ADB executable. If startup fails, check USB authorization and whether another process is listening on 8080.

For a Mac preview use `node server.js` and open the same URL. The desktop page supports the menu and preview. Editing requires tracked controllers. Run `node --test` for automated checks. No npm installation, build, certificates, or internet access required.

## Controls

| Input | Action |
| --- | --- |
| Either trigger | Grab available vertices or activate a mesh at the sphere center. Release to commit an edit. |
| Either grip | Move and rotate the workspace. Add the second grip to scale by hand separation, move by midpoint and rotate with the hands. |
| Each thumbstick up/down | Increase or decrease that hand's physical radius. |
| Right A / B | Toggle grid snapping / toggle menu at current view. |
| Left X / Y | Undo / redo across meshes. Disabled during grabs. |

The trigger checks the active mesh first. At one distinct position it grabs only the lowest available vertex ID. Move it away to separate coincident vertices. At multiple positions it grabs every available vertex in the sphere, including coincident ones. The mode and membership stay fixed until release. Selection compares positions to the first available vertex within a tolerance of 1e-7 mesh-local units (the optional tolerance in public/edit.js query). Snapping never joins IDs. Reimporting a GLB still uses the seam rules below.

With no available vertices, press inside a mesh’s local bounding box to activate it. The sphere center must be inside, even for thin or flat meshes. A box can include empty space between material primitives. Overlaps favor the nearest box center in world space, then the first mesh in menu order. A miss keeps the current mesh. Activation updates the menu and markers without adding history. Release and press again to edit. Neither hand can switch meshes during a grab.

Cyan markers are free, yellow are grab candidates and coral are captured. Selection includes hidden vertices. The first hand owns a vertex until release. Sliding through nearby vertices never expands a grab. Enlarge the workspace for finer selection. Grips pause during edits. Tracking loss or opening the menu ends a grab at its last valid pose. Release held controls before resuming. The menu temporarily hides the workspace for clear pointing.

## Models and settings

- **Files** — Slide Model to choose Cube, Plane, Sphere, Cylinder or a server file. Place self-contained GLBs in `imports/`, refresh, select and press Import selected. Loading replaces the current model and clears history. Export first to keep changes. Export GLB writes the whole model to `exports/name_edited.glb`, then `name_edited_1.glb` and so on. The status shows the result. The server creates both directories. Model files are ignored by Git.
- **Mesh** — Select the active mesh by number and name. Switch between solid and wireframe, hide markers or adjust marker radius in millimetres.
- **Tools** — Set each sphere radius independently (5–200 mm by default). Limits and grid spacings live in public/view.js.
- **Grid** — Show any combination of XY, XZ and YZ. Set line spacing, half extent from the origin, opacity and major line interval. The outer line falls on the last whole increment. Snap works with the grid hidden. A single vertex snaps immediately to the nearest grid coordinate on each model axis, even if it started off grid. A group keeps its original spacing and offsets. Only the grab point’s displacement rounds to grid increments, with the same correction applied to every vertex. Rotation remains continuous.
- **Space** — Reset workspace restores the initial centered fit, orientation and scale. Viewing changes and settings never enter undo history.

The application loads its modules locally. Once loaded, the editor and samples remain usable if USB disconnects. Refresh, file import, export and reloading the page require the server. GET /api/imports returns JSON. GET /api/imports/:filename and POST /api/exports/:filename transfer binary model/gltf-binary. Export requests are limited to 256 MiB. The server accepts only direct GLB names and uses exclusive file creation. It has no geometry processing or persistent sessions.

## Geometry and limits

public/mesh.js stores stable vertex IDs, local positions, render attribute slots, adjacent faces and neighbors. A map of undirected edges links incident triangles. Each glTF mesh instance has its own cloned buffers. Primitives belonging to one mesh can share editable boundaries. Each indexed vertex starts independent. Only pairs of unambiguous, oppositely directed boundary edges with matching endpoints (rounded to 1e-7 local units) link split slots. Point contact, shared interior edges and ambiguous edge buckets do not trigger welding. This reconstructs common UV and hard seams. Perfectly matching separate open boundaries can still join, and inconsistent winding, floating-point discrepancies or non-manifold seams can leave cracks. Original authoring intent is unavailable in general.

Original normal direction groups per vertex define smoothing boundaries. Affected triangles supply area-weighted normals. Each group rotates its authored normal by the change from its initial geometric normal. This approximates custom normals under large deformations. UVs and material assignments stay in place. Dirty geometries refresh bounds and existing UV tangents. The exporter receives a clone of only the imported root with wireframe disabled. Workspace, grid, controllers and markers are outside this hierarchy. Three.js may restructure primitives, re-encode images and omit unsupported extension data. Only the default scene is edited. Use uncompressed static triangle GLBs with embedded resources. Animation, skins, morph targets, GPU instancing, external resources and Draco, Meshopt or KTX2 decoding are unsupported.

public/edit.js transforms original grab positions through mesh world matrices and stores only changed IDs and before/after positions per operation. public/input.js handles WebXR poses and buttons. public/view.js owns grip transforms, grid and instanced markers. public/menu.js and public/files.js handle Tactile and GLB I/O.

Three.js r170 and selected addons are bundled in public/three with relative imports and their license. public/tactile is a direct copy of Tactile 0.1.30 src at 763d401. No sibling repository is required.

## Verification

Automated tests cover seams, disconnected contact, primitive boundaries, grip transitions, history, tracking loss, snapping and file isolation. A desktop Chrome round trip with embedded texture, nested transforms, multiple meshes and a transformed workspace was checked in Blender. On Quest, check both grips and independent trigger grabs, test a UV seam in wireframe, then inspect the exported GLB. Verify comfort with representative models. Selection and marker checks remain linear in active vertices. Only trigger presses without candidates scan mesh bounds, using reusable temporary vectors and a box. Bounds and tangent refreshes can dominate dense edits. Quest frame rate and practical mesh limits remain unmeasured.
