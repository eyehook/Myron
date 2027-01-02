# Myron handoff

Myron is a browser-based WebXR mesh editor for Meta Quest 3. Start with `git status -sb`, the latest commit and the version in [public/index.html](public/index.html). This snapshot describes the last completed milestone. See [README.md](README.md) for controls, geometry limitations and the manual verification checklist.

## Last checkpoint

Milestone 21 is **v0.7.42**. Session entry and View → Reset share the base-space spawn in public/spatial.js. Wait for a tracked pose with usable yaw, verify the offset, then resume rendering and input together on the following frame. As of v0.7.44 the workspace starts at the origin with identity rotation and 0.25 scale without fitting imports. Floating panels are scene siblings of the workspace and share a +Z-facing default 15 cm below and 50 cm in front of the spawn eye position. Reset closes them and clears placement. The old Settings Space tab is gone.

All 199 automated tests passed, including simulated XR offsets, controller sampling, repeated reset, reentry, panel placement and GLB regression coverage. Pages served v0.7.37 during development. Verify the new build after deployment, including standalone Quest file pickers, seated and standing entry, physical movement, both controllers, held inputs and repeated resets. No headset was connected.

Milestone 20 is **v0.7.35**. Myron starts empty and keeps the live model in memory across XR sessions. The browser page opens local GLBs with a native file picker and saves only through QuestLab’s read/write folder picker. The saved checkpoint updates after the filesystem write closes. Browsers without a writable folder picker display an error. The Files tab and Node file APIs are removed.

The suite checks session teardown and reentry with model identities, selections and history retained. A desktop Chrome smoke test at `/Myron/` checked empty startup, textured GLB load, canceled and invalid input, filesystem write and reimport with UVs, normals and transforms, plus empty GLB round trip. A connected Quest is needed to verify the physical headset browser’s read/write pickers and immersive regression workflow. Production is [Myron on GitHub Pages](https://eyehook.github.io/Myron/).

Milestone 19 is **v0.7.32**. The Tools panel shows only Vertex Transform and Vertex Select. Brushes have their own Sculpt panel. All 201 automated tests passed. Desktop Chrome round-tripped a textured cube through GLB after each brush, preserving UVs, shading splits and texture without exporting the mask. The level 5 Icosphere round trip and all three symmetry axes passed in Node.

Quest 3 Browser ran a temporary single-view WebGL benchmark on the Icosphere. Across 16 combinations of Inflate / Deflate and Smooth, 35 and 200 mm radii, X symmetry on/off and half-mask on/off, median CPU update times were 0.8–3.7 ms. Worst observed 95th percentile was 5.6 ms. Browser frame intervals varied between roughly 11 and 33 ms. Geometry count stayed at one and coarse JS heap readings stayed at 27.6 MB. Immersive stereo frame pacing, controller feel and long-session allocation behavior still need hands-on verification.

| Milestone | Delivered |
| --- | --- |
| 1 | WebXR vertex editing, static GLB import/export and Quest launcher |
| 2 | Spatial selection, snapping and interaction refinements |
| 3 | Object translation and uniform scaling |
| 4 | Hierarchical palm menu |
| 5 | Primitive creation, Snap and Settings in the palm menu |
| 6 | Symmetry editing and movement constraints |
| 7 | Duplicate, Delete, Apply Transforms and Clear Transforms, plus the flat menu |
| 8 | Object rotation, relative angular snap and live A modifier |
| 9 | Ordered multiple selection, collective grips and batch Object commands |
| 10 | Interactive single-axis alignment and B to deselect all |
| 11 | Live replacement and additive object box selection |
| 12 | Atomic nested groups, hierarchy history and GLB export |
| 13 | Radial menu reorganization and shared View controls |
| 14 | Floating Constraint panel, physical placement and independent hand routing |
| 15 | Directional Symmetrize, clipped hover preview, exact partners and reusable topology history |
| 16 | Shared Tools menu and palette, persistent vertex selection, whole-selection grabs and solid panels with grip anywhere |
| 17 | Symmetry-aware Merge and Delete, face and orphan cleanup, atomic topology or object history |
| 18 | Create, delete and flip triangles from vertex selection, editor-only Backface Culling |
| 19 | Soft Grab, Inflate / Deflate, Smooth, selection mask tint, pinnable Sculpt panel and level 5 Icosphere |
| 20 | Standalone Pages deployment, browser GLB load and save, in-memory XR reentry |
| 21 | Fixed player spawn, world-space panel defaults and unified spatial Reset |

## Interaction decisions to preserve

- Start with no selection and foveation off. Spawn at (0, 0.65, 0.75) facing −Z with natural tilt. The tabletop origin is (0, 0, 0). Keep the grid level.
- Tools → Sculpt shares the active tool with both floating palettes. Radius and 50% default intensity freeze per stroke. History.stroke holds painting or one SculptStroke. A reverses Inflate live. B clears the selection mask between strokes. Keep marker suppression and mask color overrides render-only. Positions replay through ordinary sparse vertex history.
- Tools starts on Vertex Transform. Vertex Select adds a green sphere ring. With one individual mesh, press over vertices to paint or press elsewhere to start a vertex box. Capture A at press to add. Keep accumulated paint on tracking loss and cancel boxes. MeshData.selectedVertices stores logical records valid only in the current graph. Extend via existing symmetry pairs. Clear on object changes and every topology install. Vertex Transform grabs the entire set on any selected hit. Reserve all members together and retain independent direct grabs elsewhere.
- Mesh → Vertices → Merge or Delete works under either tool. Normalize picks with existing pairs. Merge each side independently unless any centerline vertex is present, then project the entire average onto the plane. Merge selects only surviving results and their new partners on first execution. Delete and topology replay clear selection. If no faces remain, use ordinary object deletion alone to keep one history entry.
- Mesh → Triangles uses fully selected faces for Delete and Flip Normals. Create requires one valid triple or a complete paired selection. Use both sides for winding votes, then the viewer in local space. Default to the positive side for mirrored creation. Retain surviving picks on first execution and clear on topology replay. Culling defaults off and shares state with Settings → Mesh. Export and duplication use the original material sidedness.
- Outside that vertex selection context, A + either trigger toggles membership on a fresh press. The last member is active. An empty click with A held leaves selection intact. A plain trigger replaces a multiple selection. Only a single individual mesh allows vertex editing and symmetry controls. Boxes are white with yellow for active.
- Object → Group creates an explicit parent. Only outermost groups and ungrouped meshes appear in model.meshes. Use entity.isGroup to identify editor groups, since imported Three.js groups remain structural. Ungroup releases one level. Preserve cached member frames and underlying mesh identities. Duplicate and Delete include the entire group subtree. Never apply transforms to a group.
- Drag from empty space with either trigger. Capture A at press for additive selection. The physical threshold is in selection.js (boxSelection.threshold). Cache model-axis bounds once the drag starts. Rank the nearest new center last and use scene order for ties. Restore the original order on tracking loss. Keep the blue volume outside the model and tune its faces and edges in guideStyle. Alignment retains its own input routing.
- Grips manipulate the selection around combined model bounds. Transform only the highest selected nodes. Reject unsafe turns collectively. A restores the original arrangement while retaining translation and scale. Duplicate makes siblings in selection order. Delete runs deepest first. Apply preserves selected child resets through compensation nodes. Keep one history entry per command or grip. With no selection they manipulate the workspace. Keep viewing changes out of undo history and exports.
- B clears vertices first and a fresh press clears objects outside menus and grabs. Hovering over an Align axis shows one translucent plane through the yellow box center. Transform → Align → X/Y/Z centers the white boxes on the yellow reference. Grip one white box to choose among three matching coordinates or use the palm menu for all. Grip empty space or use both grips to inspect the workspace. Keep workspace ownership until both grips release and refresh the inverse workspace transform on the next individual grab. Exit retains selection. B or an unmodified empty trigger commits and clears. Keep one history entry. Alignment planes use guideStyle.alignmentOpacity and alignmentPadding.
- The ordinary root order is Add, Object, Mesh, Transform, Tools, Snap, View, Settings. Mesh contains Symmetry, Symmetrize and selection-dependent Vertices and Triangles submenus. The first sign indicates the retained half. Hover uses borrowed buffers under the guide root. Commit dismisses the ring and installs exact pairs. Keep dense vertex indices local to each topology and preserve logicalId across replacements. Transform contains Constraint, Align, Apply Transforms and Clear Transforms. View toggles Grid, Wireframe, Vertex Handles and Backface Culling through the existing Settings controls. View → Reset uses app.reset and dismisses the ring. Keep the alignment context menu separate.
- Tools → Pin and Transform → Constraint → Pin open independent floating panels. Grip anywhere, including the back and edges. Only the front accepts control activation. Tool changes wait for world gestures to finish. The cone tip coincides with the selection point. Keep panel and world gestures with the initiating hand through release. Sample panel ownership before A. The other hand can model using its captured constraint. Disable constraint options during alignment and box selection. Radial and Settings remain globally modal. As of v0.7.37, start every XR session with all panels closed. Use default placement on first pin and retain placement only within that session. Ignore any old browser layouts.
- Open Settings from the ring and use Close Settings to return. Left palm up opens the radial menu. The wider closing angle prevents accidental dismissal.
- One grip translates and rotates around the captured box center. A restores the first grip orientation and suppresses wrist rotation for either hand. Both grips scale, including while A is held. Keep one history entry until both grips release. Angular Snap defaults to 15°. Free snap chooses the nearest compound XYZ model-grid quaternion from the current wrist pose and phase baseline. Skip XY rows using the continuous Z dot bound. Keep snap.test.js as the exhaustive reference. Never accumulate previous snaps. A Y turn followed by an X turn must retain both, within one grip or across grips. Constrained snap rounds relative twist. Unsafe parent-local turns are rejected.
- The wrist anchors the bottom of an invisible panel. The panel faces the headset as a unit. Buttons, centered labels and the selector are flat and coplanar. Draw the selector over the text. Intersect the right controller's forward ray with the plane so wrist rotation works at a distance. Use that same point for hover and activation. As of v0.7.45, Add centers primitives at the workspace origin.
- The pointing hand can occlude the menu hand. Freeze the open panel at its last pose and keep the live pointer usable. On pointer loss clear hover and prevent accidental activation when tracking resumes.

## Code map

All browser modules below live in [public/](public/).

| Files | Responsibility |
| --- | --- |
| main.js, spatial.js, input.js | XR lifecycle, frame loop, controller routing and radial command definitions |
| panels.js | Floating panels, local volume tests, control feedback and placement ownership |
| radial.js, menu.js | Reusable palm menu and separate Tactile settings menu, respectively |
| groups.js, bounds.js | Recorded hierarchy changes, group-local and model-axis bounds |
| alignment.js | Cached model bounds, alignment choices and nested translation compensation |
| selection.js, mesh.js, edit.js | Logical vertices, render buffers, grabs and shared undo/redo |
| sculpt.js, mask.js | Physical brush targeting, paired deformation, bounded steps, sparse recording and display-only mask tint |
| triangles.js, materials.js | Face eligibility, winding, per-corner attributes, partial flips and display material isolation |
| vertices.js | Merge and Delete eligibility, logical remapping, face cleanup and render slot compaction |
| symmetrize.js, topology.js | Local clipping, seam-aware reflection, validation, topology swaps and replay |
| view.js, guides.js, precision.js | Workspace, grid, markers, visual guides, symmetry and constraints |
| primitives.js, objects.js | Geometry generation and object operations |
| files.js, root-level server.js | Browser GLB handling and static development hosting |

Use self-contained static triangle GLBs. Animated and skinned assets require preprocessing. Loading replaces the model and clears history. Save first to preserve edits.

## Development loop

1. Use Node 22 or newer. Dependencies are bundled. Run `node --test` from the repository root. The server test needs permission to bind localhost. For focused menu checks use `node --test radial.test.js`.
2. For Quest testing, connect one USB-debugging-authorized headset and run `./start.sh` on macOS. It configures ADB reverse forwarding and starts the local server. Open [localhost:8080](http://localhost:8080/) in Quest Browser, reload, check the displayed version and enter VR. For desktop file testing, run `node server.js`. Use Pages directly for standalone Quest testing.
3. Check the menu at both lateral extremes, tilt the pointing wrist with the hand stationary, and briefly cover the menu controller. Confirm the selector tracks the intended button and a held trigger never activates the next level. Report separately what was tested on hardware. Stop any temporary server with Control-C when done.
4. Follow [AGENTS.md](AGENTS.md) for versioning. The user checks the version to confirm the latest build loaded. Commit and push to main when requested. Refresh this checkpoint at milestone boundaries, including any unverified behavior.
