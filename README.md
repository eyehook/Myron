# Myron

A standalone WebXR vertex editor for Meta Quest 3. Edit a static triangle model with both hands and export a binary glTF file. All geometry, history and rendering stay in the browser.

## Start on a Mac

1. Install Node.js 22 or later and Meta Quest Developer Hub (or put Android platform-tools' adb on PATH). Enable developer mode on the Quest, connect by USB, unlock it and approve USB debugging.
2. Connect one authorized device and run `./start.sh` from the project directory in Terminal. The launcher follows QuestLab's startup pattern, sets `adb reverse tcp:8080 tcp:8080` and starts a Node HTTP server on 127.0.0.1. The launcher can also use the Node executable bundled with the ChatGPT desktop app.
3. Open **http://localhost:8080/** in Meta Quest Browser. Select **Enter VR**. The cube starts unselected, centered 100 cm along your initial viewing direction and 50 cm down toward the floor. The grid stays level. Fixed foveated rendering defaults to off on supported headsets. Turn your left palm up and select **Settings** with the right trigger. Select **Close Settings** to return to the model.
4. Keep the terminal open for file operations. Control-C stops the server. To remove forwarding manually, run `adb reverse --remove tcp:8080` with the same ADB executable. If startup fails, check USB authorization and whether another process is listening on 8080.

For a Mac preview use `node server.js` and open the same URL. The desktop page supports the menu and preview. Editing requires tracked controllers. Run `node --test` for automated checks. No npm installation, build, certificates, or internet access required.

## Controls

| Input | Action |
| --- | --- |
| Either trigger | With one editable mesh, sculpt with a brush or paint and box-select in Vertex Select. Otherwise grab available vertices, select a mesh at the sphere center or drag from empty space to box-select. Click empty space to deselect. Release to commit an edit. |
| A + either trigger | With one editable mesh, A adds in Vertex Select and reverses Inflate. Soft Grab and Smooth ignore A. Otherwise toggle the object under the sphere center. Drag from empty space to add objects. |
| Either grip | Translate and rotate the selection. With no selection, move and rotate the workspace. |
| Both grips | Scale the selection uniformly. With no selection, move, rotate and scale the workspace. |
| Each thumbstick up/down | Increase or decrease that hand's physical radius. |
| Right A | Restore the initial grip orientation and hold for translation only with either hand. Both grips still scale. |
| Right B | Clear selected vertices first. A fresh press with no selected vertices deselects objects. During alignment, commit first. Menus and active grabs ignore B. |
| Left X / Y | Undo / redo across meshes. Disabled during grabs. |

### Tools and vertex selection

Both hands start with **Vertex Transform**. Open **Tools → Vertex Select** to add a green ring to each sphere. You can equip the tool before choosing a mesh. With one individual mesh selected, either trigger now selects only that mesh’s vertices, even over another object. Groups, multiple objects and empty object selections keep the usual object controls.

- **Paint** by pressing the trigger over vertices and moving the sphere. Every vertex you touch stays selected. Losing tracking ends the stroke with those vertices selected.
- **Box-select** by pressing away from vertices and dragging more than 8 mm. The box selects through surfaces along model axes. Shrink it to drop vertices. Losing tracking restores the selection from before the drag.
- **Add** by holding A at the start of either gesture. Without A each new gesture replaces the previous selection. An empty click clears the vertices and keeps the mesh. An empty A-click keeps both.
- **Transform** by switching to Vertex Transform and grabbing any selected vertex. Green handles show the selection. Yellow marks direct targets, orange shows other selected targets and blue-violet marks mirrored partners. Unselected vertices in a mixed sphere stay put. Grab unselected vertices alone to edit them independently.
- **Clear** with B. Release and press B again to deselect the mesh. Changing tools, moving the object and undoing ordinary edits preserve selection. Leaving the individual mesh or replaying a topology change clears selection. Merge selects its surviving results on the initial edit only.

Symmetry includes paired vertices in both paint and box selections. Changing axes adds new partners and keeps earlier selections. Disabling symmetry leaves all selected vertices in place. Only one hand can paint or draw a selection box at a time. Selecting and switching tools leave undo and redo untouched.

### Sculpting

Start with **Add → Icosphere** for a dense surface. Choose **Tools → Sculpt** and a brush. Pin the Sculpt panel to change brushes and drag **Intensity** from 0 to 100% in 5% steps. Both hands share the setting, initially 50%. Use each thumbstick to size its sphere before pressing the trigger.

- **Soft Grab** captures vertices on press. Move your hand to pull them, with the strongest pull at the center. Return to the start to cancel the displacement.
- **Inflate / Deflate** moves vertices along the surface normals while held. Hold A to deflate and release A to inflate again within the same stroke. Inward winding reverses the result.
- **Smooth** relaxes vertices toward their connected neighbors. Holding it still continues smoothing and can shrink the surface.

With one individual mesh selected, the violet ring marks the brush. It turns red for deflation. The sphere brightens during a stroke. Either hand can start one. Release to commit one undo step. Tracking loss commits the last valid edit. Empty presses keep your selection. Grips still work between strokes.

The sphere reaches through thin surfaces. Use **Vertex Select** first to restrict sculpting to selected vertices and their symmetry partners. Darker regions are protected. B clears the mask. Handles hide until you leave sculpting. Brushes respect local symmetry and ignore snapping and movement constraints. They move existing vertices, so magnifying the workspace helps target details but cannot add resolution.

### Merge and delete vertices

Paint or box-select vertices on one editable mesh. Open **Mesh → Vertices** with any tool equipped. Each command closes the ring and takes one undo step. Neither changes the active tool, snapping or movement constraints.

- **Merge** joins the selected vertices at their average local position. Every logical vertex counts once, including vertices with several UV or shading representations. You can weld coincident vertices or join distant ones. Surviving results stay selected for Vertex Transform.
- **Delete** removes the selected vertices and every triangle touching them. Holes stay open. Remaining disconnected pieces stay in the same object. Selection clears.
- **With symmetry enabled**, both commands include existing partners. Merge averages the two sides separately unless the selection includes a centerline vertex. In that case, all picks merge into one point projected onto the plane. A single mirrored pair has only one vertex per side, so Merge stays hidden.

Cleanup removes collapsed faces, new duplicates and unused vertices. If no triangles survive, Myron deletes the mesh object and keeps its children in place. Undo restores the complete mesh and hierarchy. Topology undo and redo clear vertex selection.

### Edit triangles

With one mesh selected, open **Mesh → Triangles**. The submenu appears when the selected vertices define a valid new triangle or fully contain an existing triangle.

- **Create** joins three distinct vertices. They can be on disconnected pieces. Myron rejects collinear points and existing triangles in either winding. Neighboring triangles guide the new face’s direction. Where edges disagree or no edge is shared, the new face turns toward your headset. Check the result with Backface Culling.
- **Delete** removes only triangles with all three corners selected. **Vertices → Delete** removes every triangle touching any selected vertex. Both remove unused vertices. To repair a triangular hole, use Create while all three vertices remain selected. If a corner was orphaned, use Undo to get it back.
- **Flip Normals** reverses the winding and shading of every fully selected triangle. You can flip a new face immediately after creating it. The same selection can also include other complete faces.

With symmetry on, Create accepts three corners on one side plus their existing partners. Centerline corners count on both sides. Three centerline corners make just one face. If either side is invalid or already filled, turn symmetry off and select three vertices to repair one side independently. Delete and Flip Normals act on all complete faces in the selection including mirrored picks.

Each command closes the ring, keeps the active tool and retains surviving selected vertices. Undo and redo each take one step and clear vertex selection. New faces inherit nearby materials and corner attributes. Check texture alignment near UV seams. Create does not check for intersections.

### Object selection and direct editing

Hold **A** and press either trigger once per object. The newest addition becomes active. Removing it promotes the previous addition. Release A to keep the selection. With multiple objects selected, white wire boxes mark the selection and yellow marks the active object. Vertex handles and symmetry planes return when one individual mesh remains. An unmodified trigger replaces a multiple selection with the targeted mesh or clears it on a miss. A held trigger never repeats.

With Vertex Transform, exactly one mesh selected and A released, the trigger checks its vertices first. At one distinct position it grabs only the lowest available vertex ID. Move it away to separate coincident vertices. At multiple positions it grabs every available vertex in the sphere, including coincident ones. The mode and membership stay fixed until release. Selection compares positions to the first available vertex within a tolerance of 1e-7 mesh-local units (the optional tolerance in public/edit.js query). Snapping never joins IDs. Reimporting a GLB still uses the seam rules below.

With no available vertices, press inside a mesh’s local bounding box to activate it. The sphere center must be inside, even for thin or flat meshes. A box can include empty space between material primitives. Overlaps favor the nearest box center in world space, then the first mesh in menu order. An empty click without A clears the selection on release and sets the Mesh slider to **None**. Activation updates the menu and markers without adding history. Release and press again to edit. Neither hand can switch meshes during a grab.

Cyan markers are free. Direct targets are yellow and mirrored targets are blue-violet. During a grab the primary markers turn coral and their partners turn purple. Selection includes hidden vertices. The first hand owns a vertex until release. Sliding through nearby vertices never expands a grab. Enlarge the workspace for finer selection. Grips pause during edits. Tracking loss ends the affected grab at its last valid pose. Release held controls before resuming. The Settings panel temporarily hides the workspace for clear pointing.

### Object box selection

Press either trigger in empty space and move the controller more than 8 mm. A translucent blue box stretches from the original sphere center to the current one along the model axes. Move in any direction. Objects enter or leave the selection as their model-axis bounding boxes touch or separate from the blue box. Hidden objects count too. Release to finish.

Hold **A** when you press the trigger to keep your original selection and add intersecting objects. Changing A midway has no effect. The nearest newly selected box center to the moving corner wins the yellow active outline. Without A, every intersecting object competes. Ties favor the first object in mesh order. For alignment, finish the drag near the reference you want.

A small empty click with A leaves the selection alone. Losing tracking on the drawing hand restores the previous selection. Grips, menus, radius changes and history shortcuts wait until the gesture ends. Box selection leaves undo and redo intact. Alignment mode keeps its own trigger controls.

### Palm menu

With both controllers tracked, turn your left palm up. Aim the right controller at a menu item. The small selector circle marks where the pointing ray crosses the menu plane. Gold indicates contact. Pull the right trigger once per choice. The purple **Back** circle returns to the previous level.

- **Add** opens Cube, Sphere, Cone, Pyramid, Torus and Icosphere. Choose one to create it at the selector center. Its center snaps to the nearest grid point if snapping is on. The new object becomes active without moving the workspace. Release the trigger to edit it.
- **Object** appears with a selection. Duplicate and Delete act on the entire selection. Group appears for two or more objects, and Ungroup appears for one group.
- **Mesh → Symmetry** appears for one individual mesh. Choose Off, X, Y or Z. The outlined plane marks the local symmetry plane. Switching meshes restores each mesh’s choice.
- **Mesh → Symmetrize** rebuilds one selected mesh. Hover over a direction to see which half survives. For example, **+X to -X** keeps the highlighted positive X side and replaces negative X with its reflection. The plane crosses the local origin. Directions with no usable surface are hidden. Press the trigger to commit, close the ring and enable mirrored editing. Undo restores the previous mesh and symmetry setting in one step.
- **Mesh → Vertices** appears with selected vertices. Choose Merge or Delete as described above.
- **Mesh → Triangles** offers Create, Delete and Flip Normals when applicable.
- **Transform** always includes Constraint. Choose Free, X, Y, Z, XY, XZ or YZ. Constraints persist across selections and imports. Align appears for two or more objects. Apply Transforms requires a mesh-only selection. Clear Transforms works on any selection.
- **Tools** selects Vertex Transform, Vertex Select or a Sculpt brush for both hands. Tools → Pin opens just the two vertex tools. Sculpt → Pin opens the brushes and intensity slider.
- **Snap** switches linear and angular snapping on or off and keeps the ring open. The thumb moves right for on and left for off. This matches the Snap checkbox under Grid.
- **View** toggles Grid, Wireframe, Vertex Handles and Backface Culling without closing the menu. Backface Culling starts off. Enable it in solid view to hide the backs of faces. Export keeps each material’s original sidedness. These controls share their values with Settings. Hiding the grid leaves snapping unchanged. Vertex handles appear only on a single editable mesh. Reset Workspace restores the initial view and dismisses the ring.
- **Settings** opens the file and settings panel. Select **Close Settings** to dismiss it.

Creation, Object commands, transform commands and Settings dismiss the ring. Tool, Constraint and Symmetry choices keep their menus open. Turn your palm away from up, then back up to reopen. Turn your palm away to close the ring. If the left controller is occluded, the ring holds its last position and orientation. The right-hand selector still works for navigation and placement. Losing pointer or headset tracking hides the selector and pauses input until tracking returns. Release any held trigger before pressing again. The ring waits for grabs and the Settings panel to finish. While it is visible, modeling controls are suspended. Release held buttons and center deflected sticks before resuming.

To start from scratch, export any work you want to keep, then choose **Files → Model → Empty → Import selected**. This clears the scene and history. Add shapes with the palm menu. Exporting this scene uses `Myron_edited.glb` with a numeric suffix if needed.

### Floating Tools, Sculpt and Constraint panels

Choose **Tools → Pin**, **Tools → Sculpt → Pin** or **Transform → Constraint → Pin**. Lower your palm after the menu closes. All three panels can stay open at once. Each stays in physical space as you move around or change the workspace. The browser remembers which panels were open and where you placed them. Enter VR facing your working direction. The layout restores relative to your starting headset position and horizontal heading, then stays fixed as you move. The first upgrade from v0.7.28 keeps panel visibility and resets placement once. Closed panels keep their placement for the next time you pin them. Tool, intensity and constraint values reset on reload.

- Bring either controller’s sphere center within 8.5 cm of the front of the panel. A cone replaces the sphere. Place its tip over a button and pull the trigger once. A gold outline shows hover and a checkmark identifies the current option. Both the panel and the radial menu change the same setting. Tool changes wait until active gestures finish.
- Grip anywhere on the panel, including buttons, edges or the solid back, to move and rotate it. Only the front accepts trigger clicks. Release to leave it in place. Click **×** to close it. Pin reappears in the submenu after closing.
- A hand inside the panel cannot select, resize its sphere or issue modeling shortcuts. The other hand can continue working. A grab keeps the constraint captured at its start. A gesture that crosses the panel boundary stays with its original owner until release.
- The radial and Settings menus take priority. During alignment or a box selection, constraint choices are unavailable. Panel placement and closing remain independent of the model. Neither affects undo history or GLB export.

### Object operations

Select one or more objects, turn your left palm up, choose **Object** for duplication, deletion or grouping, or **Transform** for applying or clearing transforms. Touch a command with the selector center and pull the trigger. Each change takes one undo step (X to undo, Y to redo). The commands ignore snapping, movement constraints and workspace zoom.

| Command | What happens |
| --- | --- |
| **Duplicate** | An independent copy starts exactly on top of the original. Release the trigger and grip to move the selected copy away. Its symmetry setting and existing partners carry over. |
| **Delete** | Removes the selected mesh immediately, without confirmation. Nothing remains selected, so grips move the workspace. Undo brings the object back and selects it. |
| **Group** | Combines two or more selected objects under a new parent. Select groups and meshes together to nest them. |
| **Ungroup** | Releases the immediate children of a single selected group at their current positions. The last child becomes active. |
| **Apply Transforms** | Available for mesh-only selections. Keeps the object and its children in place. Bakes the object's local position, rotation and scale into its vertices, resets its transform and turns symmetry off. Its origin now matches the parent's origin. |
| **Clear Transforms** | Resets the local position and rotation to zero and scale to one. Geometry and symmetry stay intact. The object can move or change size, and children follow it. |

Apply and Clear preserve the selection and active object. Neither adds history when there is nothing to change. Applying an identity transform with symmetry enabled still turns symmetry off and can be undone. If a transform cannot be applied safely, the Files panel reports the error.

### Working with groups

Select at least two objects and choose **Object → Group**. The yellow outline encloses the whole group. Even the gaps between members inside that outline can be targeted. Grips, A + Trigger, box selection and alignment treat the group as one object. A group can be the yellow alignment reference. The Mesh panel lists only selectable objects.

Choose **Object → Ungroup** with just one group selected to release one level. Nested groups stay intact. Ungroup until the mesh you want is accessible, then select it alone to edit vertices or symmetry. Its previous symmetry partners are retained.

**Duplicate** copies the entire group hierarchy with independent editable geometry. **Delete** removes the entire subtree. **Clear Transforms** resets the group relative to its parent and leaves the children’s local transforms alone. **Apply Transforms** is hidden for any selection containing a group.

GLB export preserves group names, hierarchy and transforms. On import, Myron treats these parents as ordinary transform nodes, so their meshes are individually accessible again.

### Interactive alignment

1. Select two or more objects by dragging a box or using **A + Trigger**. The yellow object is the reference.
2. Open **Transform → Align** and hover over **X**, **Y** or **Z**. A translucent red, green or blue plane passes through the yellow box’s center perpendicular to the highlighted axis. Move the pointer away to restore the constraint guide. Pull the trigger to align. The white boxes immediately center on the reference along that model axis. The colored planes mark its minimum, center and maximum. Snap and movement constraints are suspended.
3. Lower your palm. Grip inside a white box with either hand and move along the chosen axis. The object jumps to the nearest of three positions where its minimum, center or maximum matches the corresponding reference coordinate. Release to leave it there. Only one grip can adjust an object at a time. Overlapping boxes use the normal targeting order, so an unselected object or the reference can block a grab.
4. To inspect the result, grip empty space to move and rotate the workspace. Both grips also let you scale it, even if you started by adjusting an object. The object stays at its last snap. Release one grip to keep moving the workspace with the other. Release both before grabbing another object. Undo and redo leave your viewpoint unchanged.
5. Raise your palm for **Min**, **Center** or **Max** to move all white boxes together. These actions keep the ring open. Lowering the palm hides the ring and keeps alignment active.
6. Choose **Exit** in the center to commit and keep the selection. To commit and deselect, close the ring and press **B** or pull a trigger in empty space without A. Release grips before exiting. A changed session takes one undo step, including the initial center alignment. Use X after exiting to undo.

Alignment uses model-axis enclosures of the transformed local geometry boxes. The editor subtracts the displacement of the nearest selected ancestor before converting each translation to parent coordinates. This holds selected descendants in place during individual adjustments, including a nested reference. Unselected children follow their parents. Singular transforms, detached objects, nonfinite positions and manually managed selected matrices are unsupported. The editor checks all combinations before moving anything. Ending XR commits the current placement.

### Precision editing

The filled radio circle marks the current choice. Picking an option keeps the submenu open. Use Back to combine settings. A new or imported object starts with symmetry Off, and the editor starts with movement Free. Neither choice adds an undo step.

For example, select a cube, choose **Mesh → Symmetry → X** and **Transform → Constraint → XY**, and pull a corner on the right. With the cube aligned to the grid, its partner moves the opposite way in X and the same way in Y. Both keep their original Z. Turn on Snap to place the primary corner on the grid in X and Y. On a rotated mesh, the shared legal direction may be narrower than the displayed global constraint.

In Free mode, wrist rotation still rotates vertices about the grab point. Axis and plane modes use only the tracked controller’s positional displacement, excluding the rotating selection sphere offset. They constrain one-grip object translation too. Two-grip object scaling, workspace manipulation and Add placement are unchanged. Deselecting hides both guides.

### Moving, rotating and scaling objects

Models load with no selection. Press the trigger inside a mesh’s bounds to select it, then hold either grip. Move your hand to translate and turn your wrist to rotate about the box center. X, Y and Z allow rotation around the named grid axis. XY, XZ and YZ allow rotation around Z, Y and X respectively. With Snap on, permitted translation components move in grid increments from their phase starting offsets.

Hold **A** before gripping to translate only. Press it at any time during a grip to restore the orientation from the first grip press while keeping the current center and scale. Release A to start rotating from your current wrist pose. Pressing A again still restores the original orientation, even after switching hands or scaling. A alone does nothing. It leaves vertex and workspace gestures unchanged.

Choose **Settings → Grid → Angular Snap** for 0°, 15° (default), 30° or 45°. The radial **Snap** switch controls both spacing and angle. In Free mode, the object snaps to the nearest combination of X, Y and Z grid angles. A 45° turn about Y followed by 45° about X keeps both turns, even across grip releases. Choose 0° for continuous object rotation with grid snapping. Vertex and workspace rotations never snap.

Hold both grips and spread or bring your hands together to scale about the bounding box center. Moving the midpoint or turning the pair leaves the object in place. Snapping rounds the longest starting box dimension to the nearest grid increment and scales the other dimensions proportionally. For example, a 0.80 × 0.40 × 0.20 box stretched to 1.18 on its longest axis becomes 1.25 × 0.625 × 0.3125 at spacing 0.25.

Add or release a hand to switch between moving and scaling. Each switch establishes a fresh starting pose. Snapping waits for movement. Release both grips to finish one undoable edit. During a grip gesture, triggers cannot edit vertices or change the selection. To move the workspace, first release both grips and pull a trigger in empty space. Workspace gestures never enter history.

## Models and settings

- **Files** — Slide Model to choose Empty, Cube, Plane, Sphere, Cylinder or a server file. Place self-contained GLBs in `imports/`, refresh, select and press Import selected. Loading replaces the current model and clears history. Export first to keep changes. Export GLB writes the whole model to `exports/name_edited.glb`, then `name_edited_1.glb` and so on. The status shows the result. The server creates both directories. Model files are ignored by Git.
- **Mesh** — Choose **None** or select the active mesh by number and name. Switch between solid and wireframe, toggle Backface Culling, hide markers or adjust marker radius in millimetres.
- **Tools** — Set each sphere radius independently (5–200 mm by default). Limits and grid spacings live in public/view.js.
- **Grid** — Show any combination of XY, XZ and YZ. Set line spacing, half extent from the origin, opacity and major line interval. The outer line falls on the last whole increment. Snap works with the grid hidden. A single vertex snaps immediately to the nearest grid coordinate on each model axis, even if it started off grid. A group keeps its original spacing and offsets. Only the grab point’s displacement rounds to grid increments, with the same correction applied to every vertex. Vertex rotation remains continuous.
- **Space** — Reset workspace fits the model in front of your current view in VR. Viewing changes and settings never enter undo history.

The application loads its modules locally. Once loaded, the editor and samples remain usable if USB disconnects. Refresh, file import, export and reloading the page require the server. GET /api/imports returns JSON. GET /api/imports/:filename and POST /api/exports/:filename transfer binary model/gltf-binary. Export requests are limited to 256 MiB. The server accepts only direct GLB names and uses exclusive file creation. It has no geometry processing or persistent sessions.

## Reusing floating panels

`public/panels.js` exports `PanelManager` and `FloatingPanel`. Supply a scene outside the workspace and open a specification with a stable id, title, rows of labeled controls, selectable state and activation callbacks. The host can supply an availability callback and override `panelDefaults` in metres. `public/input.js` supplies the Tools, Sculpt and Constraint layouts and resolves both hands before reading the global modifier.

The panel uses the bundled Tactile theme. Its flat canvas texture updates on hover, selection or availability changes. Containment and control tests use the controller tip in panel coordinates. A cached inverse transform and 8 mm exit margin keep targeting independent of the displayed pointer. Overlapping panels retain their current owner first, then use nearest surface and opening order. Register each panel in `panelSpecs` for restoration on the first tracked XR pose. Opening, closing and finishing a grab save the layout in browser localStorage under `myron.panelLayout.v2`. If storage is unavailable, placements remain cached in memory. Session end detaches the panels and page teardown disposes their resources.

## Reusing the radial menu

`public/radial.js` needs Three.js and a browser canvas. `public/input.js` defines Myron’s hierarchy. `public/radial-demo.js` remains a test fixture. Pass an unscaled scene in the same reference space as the tracked poses. The host owns pose sampling and decides when to suspend other input.

```js
import {RadialMenu} from './radial.js'
const items = [{label: 'Lights', toggle: 'lights'}, {label: 'Done', action: 'done'}]
const state = {lights: false}

const menu = new RadialMenu(scene, items, (id, tip) => {
  if (id === 'done') menu.dismiss()
}, {
  getToggle: id => state[id],
  onToggle: (id, value) => { state[id] = value }
})
// On each XR frame, pass current Three.js Matrix4 poses or null for lost tracking.
const modal = menu.update(headPose, hands, allowed)
```

- `hands` is keyed by handedness. The anchor supplies `gripPose` from WebXR gripSpace. The pointer supplies `rayPose` from targetRaySpace and boolean `pressed`. Pass absolute poses in metres. Reuse matrices and the hands object. The optional fourth update argument is a monotonic timestamp in milliseconds.
- `update` returns the current `menu.open` flag. Passing false for `allowed` closes the ring. The host must sample both hands before processing editor input and suppress held controls on exit. Only a new trigger press inside a circle activates it.
- Pass `{title, titleColor, center: {label, action}}` in the constructor options or as the second argument to `setItems`. All three fields are optional. The title sits above the hit targets. The center action appears at the root and submenus retain Back.
- Use `onHover(item)` to receive the original item when the highlight changes, a stable object with `back: true` for Back, or `null` when the highlight clears.
- Supply arrays of `{label, children}`, `{label, action}` or `{label, toggle}`. Back is generated automatically. The action callback gets the identifier and current world-space selector center. Copy the vector if retaining it beyond this frame.
- For toggles, `getToggle(id)` reads the host boolean and `onToggle(id, requestedValue)` requests its inverse. The component reads back the authoritative value each visible frame. It swaps between cached label and switch textures without rebuilding the level or adding a draw call.
- `menu.dismiss()` clears hover, feedback and navigation, and blocks reopening until the tracked palm leaves the opening range. Tracking loss alone does not rearm it. `menu.setItems(items)` closes the menu and replaces the hierarchy. `menu.close()` resets navigation. Call `menu.dispose()` on teardown to release scene objects, materials, geometry and cached label textures.

For a mutually exclusive choice, define each item as `{label, group, value}`. Provide `getOption(group)` and `onOption(group, value)` in the constructor options. The host supplies one current value per group. A press on that value does nothing. Other presses request a change without closing the level. Visible indicators follow host state each frame using cached empty and filled graphics. An optional `available(item)` predicate filters items when a level opens or is revisited. Myron uses `requiresMesh` for Object and Clear Transforms and `single` to show Mesh only for one editable mesh.

Constructor overrides use the keys in `radialDefaults`.

| Options | Defaults and conventions |
| --- | --- |
| `offHand`, `mainHand`, `palm` | Left anchor, right pointer. Local +X points out of the left palm. For a mirrored right grip try [-1, 0, 0]. |
| `openAngle`, `closeAngle` | Open within 35° of world up and close beyond 70°. The gap prevents flicker. |
| `ringRadius`, `clearance`, `sphereRadius`, `backRadius` | 0.115, 0.09, 0.033 and 0.029 m. The bottom of the ring stays one button radius plus clearance above the grip. |
| `labelSize` | 0.014 m label height. Short labels work best. |
| `pointerRadius`, `pointerDirection` | 0.006 m radius and local [0, 0, -1]. Hover, activation and placement use the forward ray’s intersection with the ring plane. A parallel ray or a ray pointing away hides the selector. |
| `normalColor`, `hoverColor`, `backColor`, `activeColor`, `pointerColor`, `flashMs` | Three.js colors for blue, gold, purple, green and ivory. Action feedback lasts 320 ms. |

The ring pivots around its bottom point so its center faces the headset. A low wrist tips the top away from you. Head rotation alone does not tilt the menu. It keeps its last yaw directly under the headset and falls back to vertical within one radius of the pivot. Ring spacing grows as needed for a 1 cm gap between adjacent circles and the center button. Contact uses squared distance in ring coordinates. The closest center wins, with definition order breaking ties. The invisible panel faces the headset as a unit. Circular buttons, centered labels and the selector all lie on its surface. The selector draws over the labels. Buttons share geometry and state materials. The menu and pointer draw over scene content in the existing render pass. They live outside the model and workspace.

## Generated primitives

Defaults in `public/primitives.js` use model units. The local origin is at the bounding box center. Placement converts the selector center through the inverse workspace transform, then optionally rounds all three coordinates to grid increments. Objects align with model axes, with Y up.

| Shape | Dimensions and segments | Editable vertices | Triangles |
| --- | --- | ---: | ---: |
| Cube | Side 1 | 8 | 12 |
| Sphere | Radius 0.5, 12 longitudes × 8 latitudes | 86 | 168 |
| Cone | Radius 0.5, height 1, 12 sides and a base center | 14 | 24 |
| Pyramid | Square base of side 1, height 1 | 5 | 6 |
| Torus | Major radius 0.35, tube radius 0.15, 16 × 8 segments | 128 | 256 |
| Icosphere | Radius 0.5, five subdivisions | 10,242 | 20,480 |

Each generator supplies an explicit logical ID for each render slot to `MeshData`. Hard faces have separate normal groups. Smooth surfaces share logical points across UV seams, including both torus wraps and the sphere poles. Each shape owns its gray material. GLB stores standard render attributes and indices. Reimport uses the seam rules below, so internal editor IDs and history do not travel with the file. Blender retained the exported name `Cube.001` in testing. Three.js strips the period when loading that GLB back into Myron (`Cube001`).

Creation is one history entry. Undo first reverses later transforms and vertex edits, then detaches the object and restores the previous selection if it remains available. Redo reattaches the same mesh and selects it. A new edit that clears redo releases detached geometries and materials. Loading a replacement scene releases both live and detached objects.

## Object operations and history

`public/objects.js` records operations against the affected object references. Replay uses those references regardless of current selection. Duplicate creates a sibling with a new Three.js UUID and an available numbered name such as `Cube.001`. A logical vertex is identified by its owning mesh and local ID. The copy has fresh vertex records in the same order, so triangle membership, neighbors, render slots, shading fans and symmetry partner IDs transfer directly. The pairing array is copied, including self references for centerline vertices. No positional matching runs. For an individual mesh, only its material primitives are copied. Other child objects remain with the source. Explicit editor groups copy all descendants.

**Grouping.** Grouping places a parent at the center of the selected model bounds with model-axis orientation and unit scale. The shared parent is preferred when possible. Otherwise the group goes under the model root. When an imported mesh and its descendant are selected together, the mesh carries its subtree once. Ungroup releases the direct children in selection order and restores access to their imported descendants. Undo Group restores original parents and sibling order. Ungroup uses the current group parent and placement. Both operations preflight local transforms and reject singular matrices, unsupported manual child transforms or conversions requiring shear.

The local outline and point test use the cached union of descendant mesh boxes in group coordinates. For alignment, constraints, snapping and box selection, each cached mesh box is transformed into model coordinates before taking the union. Ordinary group motion leaves these local caches valid because the member transforms stay fixed.

**Mesh hierarchy.** Delete detaches the object and stores its scene and editor list indices. If it has descendants, a transform-only group at the same sibling index carries their original parent transform. Undo restores the actual node, children, ordering, symmetry and selection. Apply compensates each direct child's local matrix C with M × C, where M is the original local object matrix. If translation, rotation and scale cannot represent the product accurately, an intermediate group retains M and the child retains C. This preserves shear from nested nonuniform scales and rotations. These groups are part of the resulting scene hierarchy and can appear as empty nodes in Blender. Clear leaves child transforms untouched.

**Geometry.** Apply maps logical points to M × p and writes their render slots. It normalizes inverse-transpose transformed normals and transforms tangent directions by the linear part of M. A negative determinant reverses triangle winding in both the index buffer and the logical faces and flips tangent handedness. Texture coordinates, adjacency and hard-edge groups stay intact. The parent and workspace transforms never enter M. Bounds and shading references refresh for later edits.

**History and ownership.** Apply records the affected logical coordinates, render positions, normals, optional tangents, smoothing references and any reversed indices. Undo restores the original data and exact symmetry map. Redo uses the recorded baked values. Clear records the transform alone. Duplicate and Delete retain detached objects for replay. Each duplicate owns its geometry and materials and shares immutable textures. Invalidating redo releases abandoned copies and created objects. Scene replacement and teardown dispose live and history-only resources once, including shared textures. Only attached model content is exported.

**Limits.** Myron expects editable nodes with automatic translation, rotation and scale updates and material primitives in a common local frame. Apply rejects singular or non-finite transforms, invalid normals, unsupported tangent layouts and non-finite baked buffers before changing geometry. Render buffers use 32-bit floats. As with vertex edits, very large coordinates can reduce precision. Undo history is in memory, so repeated baking of dense meshes can increase memory use until the model is replaced.

## Symmetry and constraint implementation

**Pairing.** `public/precision.js` uses a tolerance of 1e-6 in local geometry units. Each mesh owns an integer array indexed by logical vertex ID. A self reference means centerline and -1 means unmatched. Enabling or changing axes hashes negative-side vertices into tolerance-sized cells. Each reflected positive-side point searches the neighboring 27 cells, with an exact distance check. Candidate pairs are taken in order of squared distance, then positive and negative vertex IDs, skipping already reserved entries. This deterministic greedy match can leave ambiguous points unmatched. Dense clusters of coincident points can increase candidate counts. No geometry changes during pairing.

Pairing persists across movement, selection, undo and redo. Turning symmetry Off discards the array. Manually enabling an axis builds a positional map and leaves unmatched vertices alone. Creation undo retains the detached mesh and its pairings until redo is discarded.

**Symmetrize.** Each direction clips triangles in local coordinates, treating points within 1e-7 local units of the plane as centerline. Adjacent triangles share cuts by logical edge. Separate render slots retain hard edges and UV seams. Reflected triangles reverse winding and reuse source UVs. Coplanar faces remain once. The operation adds no caps and performs no mesh repair. A mesh entirely on the source side produces two disconnected halves.

The replacement graph uses stable `logicalId` values across changes and dense `id` indices within a topology. Pairing comes directly from reflection. History keeps the affected mesh’s graphs and buffers for exact replay, so repeated operations on dense models can consume substantial memory. Export includes the resulting surfaces and excludes editor guides and pairing metadata.

**Merge and Delete.** `public/vertices.js` remaps logical connectivity and compacts surviving render slots separately for each material primitive. Merged vertices receive fresh logical IDs. When different original triangles collapse to the same connectivity, the first original connectivity in mesh order wins. Existing surfaces sharing that original connectivity keep their winding. Independent shading fans stay separate, even if their normals match. The replacement passes through `public/topology.js` and rebuilds pairings once using the current symmetry axis. Empty results go directly through object deletion.

**Triangle edits.** `public/triangles.js` chooses the positive half as the source for paired creation and considers edge traversal on both sides. A stable logical ID order resolves edge-on or untracked views. Each side selects its own material by shared-edge support, then vertex contact. New faces have independent shading fans. A partial flip splits only render slots used by both flipped and untouched triangles. Topology replay restores recorded buffers and pairing maps. `public/materials.js` keeps editor material copies separate from authored materials and shares textures.

**Grab ownership.** Only directly targeted positions determine absolute versus relative snapping. Both partners belong to one hand until release. If both are inside, the nearer member drives the pair, with the lower ID winning equal distances. Each frame reflects the primary’s local displacement from its original position and adds it to the original partner position. This includes Free rotation and preserves small initial mismatches. Centerline points stay on the local plane during edits. Unmatched points need no partner. Undo stores actual positions for all changed vertices and never recomputes a reflection.

**Combining spaces.** Let A be the full linear transform from geometry to grid coordinates, including rotated and nonuniformly scaled parents, and e the local symmetry axis. For grid displacement d the reflected displacement is `d − 2 (A e) ((A⁻ᵀ e) · d)`. Project d onto the allowed axes first. If A e includes a blocked component, both sides can move only tangent to the symmetry plane. Centerline vertices also require tangency. Restrict the plane normal A⁻ᵀ e to the allowed axes, normalize it and subtract the displacement along that normal. Relative components below 1e-10 are treated as numerical noise. The projection is cached on the first grab update.

Constrained groups share this translation whenever a nonzero shared direction exists. When a single permitted axis has no legal direction for a pair or centerline point, those rows stay fixed and independent rows can still move. A near-center point is corrected during movement using only permitted directions. If reaching the exact plane would require changing a blocked coordinate, its original tolerance-sized offset remains. Free movement applies the centerline restriction directly in local coordinates.

Single-position snapping rounds the primary target on permitted grid axes. Group and object snapping round relative displacement. For an oblique shared direction, project the intended displacement, round, then project again. The final point can fall between grid intersections. This preserves blocked coordinates and symmetry. The partner is never snapped separately.

**Guides.** `public/guides.js` reuses planes, an outline, lines and arrowheads under the workspace, outside the editable scene. The symmetry plane uses the complete object transform and the maximum absolute local bound on each in-plane axis. The movement guide uses the grid-aligned enclosure of the transformed local box, which can exceed the tight bounds of rotated geometry. Both use red X, green Y and blue Z. Transparent fills do not write depth, and render order separates overlapping guides. Geometry revisions, transforms and mode changes invalidate cached extents. The same resources serve every selection, and `dispose()` releases them on teardown. GLB export includes only the resulting geometry and model transforms.

## Geometry and limits

public/mesh.js stores stable vertex IDs, local positions, render attribute slots, adjacent faces and neighbors. A map of undirected edges links incident triangles. Each glTF mesh instance has its own cloned buffers. Primitives belonging to one mesh can share editable boundaries. On import each indexed vertex starts independent. Only pairs of unambiguous, oppositely directed boundary edges with matching endpoints (rounded to 1e-7 local units) link split slots. Point contact, shared interior edges and ambiguous edge buckets do not trigger welding. This reconstructs common UV and hard seams. Perfectly matching separate open boundaries can still join, and inconsistent winding, floating-point discrepancies or non-manifold seams can leave cracks. Original authoring intent is unavailable in general.

Original normal direction groups per vertex define smoothing boundaries. Affected triangles supply area-weighted normals. Each group rotates its authored normal by the change from its initial geometric normal. This approximates custom normals under large deformations. UVs and material assignments stay in place. Dirty geometries refresh bounds and existing UV tangents. The exporter receives a clone of the editable scene root with wireframe disabled. Workspace, grid, controllers and markers are outside this hierarchy. Three.js may restructure primitives, re-encode images and omit unsupported extension data. Only the default scene is edited. Use uncompressed static triangle GLBs with embedded resources. Animation, skins, morph targets, GPU instancing, external resources and Draco, Meshopt or KTX2 decoding are unsupported.

**Multiple selections.** The pivot and movement guide use the combined model-axis enclosure of the selected local boxes. The pivot stays fixed within a phase. Snap and constraints apply once to the collection. Free angular snap starts from model axes for a new collective gesture and tracks the collective orientation across phases. A restores the original arrangement with the accumulated displacement and uniform scale. Only the highest selected nodes change local transforms. Selected descendants contribute bounds and inherit exactly one change. A turn that would require shear on any root holds the last valid turn for all roots. Manual root matrices and singular parent transforms block the entire grip.

Each duplicate is a sibling of its source, including separately selected descendants. Delete works deepest first. Applying transforms to a directly selected parent and child keeps the original parent transform in a compensation node so both edited nodes can reset their own local transforms. Selection and gripping never add scene nodes. Symmetry pairings survive manipulation. The editor draws pooled 12-edge boxes outside the exported model.

**Object grip sessions.** The first grip captures the selected nodes, local transforms, constraint and snap increments. Hand changes and single-hand A transitions start fresh phases. Each phase captures its own transform and pivot. The session orientation remains available until the last release. Undo and redo store one transform pair per changed root, skipping equivalent results including opposite quaternion signs.

**Rotation.** For controller orientation C and workspace orientation W, the model rotation is `W⁻¹ (C C₀⁻¹) W`. With Snap off or Angular Snap at zero, Free mode uses the complete relative quaternion. With angular snapping, Myron applies the relative wrist rotation to the phase’s starting model orientation. It chooses the nearest quaternion from the grid of products `Qx(i × step) Qy(j × step) Qz(k × step)` using the largest absolute dot product. This fixed XYZ convention supports compound poses. When a sequence of exact turns lands between grid poses, the nearest grid pose wins. The wrist path never enters the calculation. The exact phase start remains available to prevent a jump on grabbing an off-grid import. Axis and plane constraints instead project the quaternion vector onto the permitted axis, retain the scalar part and round the resulting relative twist angle. A degenerate twist yields identity.

**Snap lookup.** Cache XY quaternions and Z half-angle factors separately. For each XY pair the dot product with the target is `u cos(Z/2) + v sin(Z/2)`. Its absolute value cannot exceed `√(u² + v²)`. Skip rows that cannot improve the current score, then check the remaining discrete angles in the original order. Close decisions use the original normalized quaternion dot product to preserve tie behavior. Run `node --test snap.test.js` to compare against the v0.7.14 exhaustive search. Run `SNAP_BENCH=1 node --test snap.test.js` for median lookup times over seven warmed runs of 10,000 poses.

For parent-to-model linear map P, the parent-local turn is `P⁻¹ R P`. Myron checks this against a reconstructed pure rotation. Nonuniform or sheared ancestors can make a turn unrepresentable with fixed local scale. In that case the last valid orientation holds while translation and scaling remain available. No geometry baking or hierarchy changes occur. For parent-local center offset d and accepted turn Q, the origin correction is `d − Qd`, applied after translation snapping. A restores the session quaternion directly. During scaling it reorients the offset while retaining the phase distance and reference dimension so an altered box cannot change the snap result.

Object grips use tracked ray origins before the sphere offset. Translation converts displacement through the inverse workspace transform, applies grid rounding in model axes, then converts the result into parent coordinates. Scaling transforms the combined geometry bounds into a model-axis-aligned box once per phase. This enclosure can be larger than the exact geometry for rotated shapes. The starting center in parent space stays fixed by compensating for the scaled origin offset. Separations below 1 mm cannot start scaling. A box with no measurable extent cannot scale. Continuous shrinking stops at a smallest absolute local scale component of 1e-6 or its starting magnitude if smaller. Snapped sizes have a one-increment minimum.

History stores local position, quaternion and scale before and after an object grip. Material primitives share their imported node. Child nodes follow parent edits. Export retains node transforms without baking them into vertices. Object grips reuse local geometry bounds and skip vertex queries. Marker positions still update in world space to keep their physical size constant.

public/edit.js transforms original grab positions through mesh world matrices and stores only changed IDs and before/after positions per operation. public/input.js handles WebXR poses and buttons. public/view.js owns workspace grip transforms, grid and instanced markers. public/menu.js and public/files.js handle Tactile and GLB I/O.

Three.js r170 and selected addons are bundled in public/three with relative imports and their license. public/tactile is a direct copy of Tactile 0.1.30 src at 763d401. No sibling repository is required.

## Verification

Automated tests cover object operations, reflected winding, child transforms, resource disposal, primitive topology, placement, creation history, toggle synchronization, dismissal, seams, disconnected contact, primitive boundaries, grip transitions, history, tracking loss, snapping and file isolation. A desktop Chrome round trip with embedded texture, nested transforms, multiple meshes and a transformed workspace was checked in Blender. On Quest, check both grips and independent trigger grabs, test a UV seam in wireframe, then inspect the exported GLB. Verify comfort with representative models. Selection and marker checks remain linear in active vertices. Only trigger presses without candidates scan mesh bounds, using reusable temporary vectors and a box. Bounds and tangent refreshes can dominate dense edits. Quest frame rate and practical mesh limits remain unmeasured.
