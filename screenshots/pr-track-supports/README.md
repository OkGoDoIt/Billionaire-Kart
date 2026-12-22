# Track scenery audit · #660

All 13 courses use the same start and finish gantry. Its uprights now stop inside the lower rail. The cross-braces fit between the two bands of trim, and the light housing meets the beam. The sign faces, lights, road layout, and racing line keep their original positions.

[Crypto Cove before](before-gantry.png) · [After](after-gantry.png)

## Course results

The clipping check sampled 1,682 sign faces across the 13 courses and flagged none. The last column covers additional changes beyond the gantry.

| Course | Signs checked | Other repairs |
| --- | ---: | --- |
| Apple Park | 155 | Seated the rainbow arches on the stage, supported the studio chairs, and extended the workshop wall to the floor and ceiling. |
| Bliss Hills | 85 | Attached the billboard lamps and the red flags on the mines. |
| Boring Tunnel GP | 23 | Attached the billboard lamps. |
| Burning Circuit | 117 | Connected floodlights to their towers, supported the canopy lamps, and tucked the awning into the trailer. |
| Capitol Hill Climb | 254 | Attached the billboard lamps and seated both fender flags on their poles. |
| Crypto Cove | 177 | Attached the billboard lamps, connected the lifeguard ramp to its deck, opened the railing at the ramp, and mounted yacht radar equipment. |
| Datacenter Dash | 319 | Attached the billboard lamps. |
| Davos Circuit | 66 | Lowered both watchtower roofs onto the cabins. |
| International Waters | 139 | Mounted yacht radar domes and jet ski handlebars, aligned the flags with their poles, and seated the shop and counter on the pontoon. |
| Mars Colony | 83 | Mounted the hiring sign lights, shortened the final tower braces, and supported the beacon. |
| Silicon Valley | 139 | Attached the billboard lamps. |
| Singularity Speedway | 64 | Seated the miniature spectators on the bleachers and joined the roof to the rear wall. |
| WeWork Memorial | 61 | Attached the office chair armrests to the seats. |

## Close-ups

These views isolate individual models at matching camera angles.

| Model | Original | Revised |
| --- | --- | --- |
| Lifeguard tower | [Before](before-lifeguardTower.png) | [After](after-lifeguardTower.png) |
| Launch tower | [Before](before-launchTower.png) | [After](after-launchTower.png) |
| Floodlights | [Before](before-lightTower.png) | [After](after-lightTower.png) |
| Fender flags | [Before](before-motorcade.png) | [After](after-motorcade.png) |
| Mine flag | [Before](before-mine.png) | [After](after-mine.png) |
| Jet ski | [Before](before-jetSki.png) | [After](after-jetSki.png) |

## Coverage

Reviewed individual grid views on each track. A temporary scan compared part bounds before the model builder merged them, then source inspection and close-ups helped distinguish missing supports from separate objects that share a material. Bounds can overlap even when surfaces do not touch, and moving objects can separate intentionally.

Run `node tools/sign-clip-check.mjs` to check for geometry cutting through sign faces and posts on the road. Run `node tools/sign-sight-check.mjs` to check visibility from the racing line and grid at high, medium, and low quality. These checks cannot rule out every visual defect at every camera angle.
