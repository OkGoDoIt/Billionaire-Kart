// Numbered notes follow control points in src/tracks/<id>.js. These are places
// on the real road, not percentages of a lap. The map is drawn from the same road.
export const courses = {
  'silicon-valley': {
    color: '#68ffc5', shade: '#14425a', type: 'report', driver: 'jensen',
    topic: 'The VC fork, the meadow shortcut, and the Golden Gate Bridge',
    notes: [
      [0.78, 'Take the VC fork', 'At the office island by the start line, duck left. Follow the coins through the narrow lane for a boost. In a crowd, the wide lane gives you room to pass.', -10],
      [1.55, 'Cut the first climb', 'As the lanes meet, aim just left of center for a boost pad. Use a boost item as the pad wears off to cut across the grass inside the bend.', 10],
      [21.5, 'Collect the bridge toll', 'Line up down the middle of the Golden Gate Bridge to scoop up five coins. Pick your side of the office island before the next lap.'],
    ],
  },
  'bliss-hills': {
    color: '#baef59', shade: '#155695', type: 'window', driver: 'bill',
    topic: 'The meadow shortcut, the ramp, and the minefield',
    notes: [
      [21.6, 'Choose at the ramp', 'No boost handy? Stay right. The little ramp drops you onto a speed pad for the long left turn.'],
      [24, 'Play Minesweeper at speed', 'With a boost, skip the ramp and cut left through the meadow. Follow the cleared squares between the mines. A straight line can get surprisingly expensive.'],
    ],
  },
  'crypto-cove': {
    color: '#ffe054', shade: '#194750', type: 'exchange', driver: 'jensen',
    topic: 'The sand cut, the pier jump, and the sea cave',
    notes: [
      [4, 'Buy the dip', 'Coming off the promenade, save a boost for the beach. Cut across the sand on the right and aim for the entrance to the wooden pier.'],
      [9, 'Sell before the drop', 'Finish turning on the pier before you hit the ramp. Point the kart at dry land. The rocket on the price chart is a terrible role model.'],
      [13, 'Thread the cave', 'Climb the headland with a right drift, then switch left into the cave. Save a boost for the downhill run back to the waterfront.'],
    ],
  },
  'datacenter-dash': {
    color: '#83eeff', shade: '#0c4769', type: 'bill', driver: 'satya',
    topic: 'The coolant jump and the final-lap lake bed shortcut',
    notes: [
      [4.65, 'Clear the coolant', 'Line up between the server racks in Training Hall 9. Aim straight out the back door to hit the middle of the jump.'],
      [9.35, 'Wait for the lake to disappear', 'Follow the shore until the lake bed opens as the leader starts the final lap. Take the boost pad on the left and cut across the exposed bed. Steer clear of the last puddle by the pipes.'],
      [19, 'Leave room for the hairpin', 'Back on the road, move left before the tight right turn by the transformer yard. Release your drift as the road straightens.'],
    ],
  },
  'capitol-hill': {
    color: '#ffcb83', shade: '#513659', type: 'filing', driver: 'trump',
    topic: 'The Mall shortcut and the steps past the second hairpin',
    notes: [
      [5.82, 'Skip the obelisk', 'Beside the reflecting pool, look right across the Mall. Boost between the signs and bushes to meet the uphill road on the far side.'],
      [20, 'Follow the red carpet', 'Drive straight through the dome. Start on the left as you come out so you have room for the first of three tight turns.'],
      [29.48, 'Take the steps', 'Once the leader starts the final lap, the barricade opens. Cut left across the steps inside hairpin two instead of following the whole bend.'],
    ],
  },
  'burning-circuit': {
    color: '#ffb958', shade: '#752957', type: 'festival', driver: 'murdoch',
    topic: 'The ring of fire, the dune cut, and the boardwalk jump',
    notes: [
      [12.6, 'Aim through the ring', 'Finish weaving through the fire jets before takeoff. Press drift at the lip for a trick. Aim for the boost pad in the middle beyond the ring.'],
      [16.4, 'Go over the dune', 'With a boost item, turn left off the road and climb the big dune along the airborne coins. Without one, stick to the outside road and its ramp.'],
      [21.2, 'Stick the landing', 'Both routes meet just before the boardwalk. Aim for the center pad and straighten the kart before you fly over camp.'],
    ],
  },
  'mars-colony': {
    color: '#ffad7c', shade: '#742f36', type: 'listing', driver: 'elon',
    topic: 'Low-gravity jumps, the crater, and the Dust Bowl shortcut',
    notes: [
      [11, 'Launch from the pad', 'Pass under the rocket and straighten up for the canyon jump. Low gravity gives a small aiming mistake a lot of time to grow.'],
      [16, 'Ride the crater wall', 'Stay on the bank through the bowl, then unwind the turn early. You’ll need space to switch directions between the solar panels.'],
      [23.25, 'Cut through the dust', 'Keep a boost for the left hairpin after the solar field. Fire it across the dusty inside of the turn to skip the long way around.'],
    ],
  },
  'singularity-speedway': {
    color: '#f0a3ff', shade: '#472179', type: 'chat', driver: 'sam',
    topic: 'The ACCELERATE fork, neon chicane, and final light rings',
    notes: [
      [4.15, 'Pick a side early', 'On the climb to the orb, ACCELERATE on the left has two boosts and a very close view of the void. ALIGNED on the right has room for company.'],
      [23, 'Look past the spiral', 'When the road levels out, steer left, right, then left between the neon bends. A big boost here can send you into space ahead of schedule.'],
      [46, 'Ignore the sign', 'The FINISH THIS WAY arrow points into empty space. Turn right along the banked road to the chain of boosts in the light rings.'],
    ],
  },
  davos: {
    color: '#94e3ff', shade: '#204076', type: 'summit', driver: 'zuck',
    topic: 'Alpine switchbacks and the Great Reset ski jump',
    notes: [
      [7, 'Climb in two moves', 'Turn left around the first switchback, then right around the next. Look for the boost pads on the left coming out of the first turn and the right coming out of the second.'],
      [21.65, 'Pick your takeoff', 'At the Great Reset, the wide ramp is the easier landing. Take the skinny ramp on the left for the high coins and a much longer look at the town.'],
      [26.8, 'Beat the descent', 'Grab an item as you leave the stadium. Swing back to the middle for a boost on the way down past security.'],
    ],
  },
  'international-waters': {
    color: '#ffd95c', shade: '#005a78', type: 'postcard', driver: 'bezos',
    topic: 'Low tide, the sandbar shortcut, and four jumps across three yachts',
    notes: [
      [4, 'Watch the tide', 'Go around the sandbar hairpin until the leader starts the last lap and the tide goes out. Then cut across the exposed sand inside the bend and aim for the road along the channel.'],
      [18.25, 'Board at speed', 'On the way back from the floating settlement, stay in the middle of the quay. The boost pad lines you up for the first jump onto Sovereign Immunity.'],
      [31, 'Look one yacht ahead', 'Each deck rises and falls on its own. Cross the boost pads down the middle and aim at the next deck before every takeoff. The fourth jump puts you back on the causeway.'],
    ],
  },
  'wework-memorial': {
    color: '#ffcd78', shade: '#4f3542', type: 'memo', driver: 'holmes',
    topic: 'The Hot Desk Express, the office stairs, and the balcony',
    notes: [
      [18, 'Catch the Hot Desk Express', 'Coming down from the lounge, follow five coins along the right side of the cubicles. Watch for a parked dolly on the final lap, then turn left.'],
      [56, 'Take the green stairs up', 'After the kitchen, ease off before the landings. Turn on the flat part so you’re pointing up the next flight before you accelerate.'],
      [108, 'Find the red stairs down', 'That start line below the balcony is a tease. Stay upstairs until the red fire stair, then turn on the landing to get back to reception.'],
    ],
  },
  'boring-tunnel': {
    color: '#7dffbe', shade: '#2c2864', type: 'transit', driver: 'elon',
    topic: 'The wet cement shortcut and the Ring Hairpin',
    notes: [
      [3.08, 'Wait for green', 'At the dig, follow the right-left bend until the final lap. The straight lane is wet cement. When the EXPRESS OPEN sign goes green, drive straight through.'],
      [8, 'Let it rip underground', 'Once you’ve turned past the station, the deep straight gives you space for a boost. Get your kart lined up before you fire it.'],
      [12.6, 'Look through the ring', 'Hold the curve as you climb through the Ring Hairpin. Point down the tunnel before the jump so you come out facing the finish.'],
    ],
  },
  'apple-park': {
    color: '#c5e1ff', shade: '#364455', type: 'keynote', driver: 'cook',
    topic: 'The plaza, Design Gallery, and rooftop finish',
    notes: [
      [10, 'Plaza · Take the right lane', 'Take Outside Checkout on the right for a boost when the arm’s up. If it’s down, In-App on the left is always open. Take the stairs at the end of the loop.'],
      [30, 'Gallery · Pick a side', 'As you approach Split View on the second floor, line up with the right-hand boost to get past the divider. Follow the emergency exit up to the roof.'],
      [55, 'Roof · Save the last turn', 'Start wide and turn in late. Aim down the middle for the last boost pad, just before the rooftop finish.'],
    ],
  },
};
