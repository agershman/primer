import type { Lesson } from "./reading.js";

const shutter = {
  label: "Nikon · Capturing or freezing motion",
  url: "https://www.nikonusa.com/learn-and-explore/c/tips-and-techniques/capturing-or-freezing-motion-in-photos",
};
const moon = { label: "NASA Science · Moon phases", url: "https://science.nasa.gov/moon/moon-phases/" };
const venice = { label: "UNESCO · Venice and its Lagoon", url: "https://whc.unesco.org/en/list/394/" };
const sea = {
  label: "Smithsonian Ocean · How octopuses and squids change color",
  url: "https://ocean.si.edu/ocean-life/invertebrates/how-octopuses-and-squids-change-color",
};
const pollen = {
  label: "US Forest Service · Pollination guide (PDF)",
  url: "https://www.fs.usda.gov/wildflowers/pollinators/documents/simpletruthbrochure.pdf#page=2",
};
export const collection: Lesson[] = [
  {
    id: "flight",
    art: 1,
    trail: "Photography",
    title: "How to catch a bird in flight",
    keywords:
      "birds bird flight flying sharp action freeze photograph picture photography camera shutter photos kids blur blurry",
    intro:
      "A bird cuts across the frame. You press the shutter and get a blue streak. What would it take to see the feathers?",
    simple:
      "A camera gathers light for a little while. If the bird moves across the picture in that time, it makes a streak. A shorter time gives the bird less chance to move.",
    body: "Look at a bright window through a gap between your fingers. Move your hand. The view changes even though the window stands still. Now imagine recording all those changing views on top of one another.\n\nA camera records light over an interval called the exposure. If the bird moves across the sensor during that interval, each bright feather paints a tiny path. Shorten the interval and the path gets shorter. That’s the idea behind a fast shutter speed.\n\nTry a starting point of 1/1000 second in bright daylight, if your camera allows it. Check the result. If the eye looks crisp but the tips of the wings are still soft, you’ve captured two speeds in the same picture.",
    deep: "With the same lens, framing and sideways motion, a change from 1/250 to 1/1000 second cuts the distance traveled during the exposure to a quarter. You also collect a quarter as much light with the same aperture. A wider aperture can let in more light. Raising ISO changes the brightness of the result without capturing those missing photons.",
    tryIt:
      "Ask someone to wave a hand near a bright window. Compare two shutter speeds. Look at the fingertips and the wrist separately.",
    question: "Why might a bird’s eye look sharp while the tips of its wings blur?",
    answer:
      "The tips can move much farther across the frame than the eye during the same exposure. A shorter exposure can reduce that blur.",
    sources: [
      shutter,
      {
        label: "Nikon · Understanding shutter speed",
        url: "https://www.nikonusa.com/learn-and-explore/c/tips-and-techniques/understanding-shutter-speed",
      },
    ],
  },
  {
    id: "pan",
    art: 1,
    trail: "Photography",
    title: "When blur tells the story",
    keywords: "panning speed movement motion cyclist track background pan photography",
    intro: "Keep the bird sharp and let the background rush past. The trick is how you move.",
    simple:
      "Follow a moving subject with your camera. If you keep it in the same place in your picture, it can look sharp while the world behind it smears into lines.",
    body: "Imagine watching a cyclist through a small window. The cyclist enters on the left and disappears on the right. Now imagine that you can move the window along with the rider. What happens to the trees behind them?\n\nPhotographers call that movement panning. Start following the subject before you take the picture. Keep one detail, perhaps the rider’s shoulder, in the same part of the frame. Turn smoothly through the exposure and keep moving afterward.\n\nIf you match the motion well, the shoulder moves very little across the sensor. The trees sweep past. Those long streaks give a still photograph a sense of speed.",
    deep: "You are matching angular speed, the rate at which the direction to the subject changes. A rider passing close to you usually demands a faster sweep than one far away. The feet can blur even in a successful pan because they move relative to the rider’s shoulder.",
    tryIt:
      "Roll a toy car across a table with books behind it. Try one picture with a still camera and another while following the car. Which part of each picture moved the least?",
    question: "Why can a stationary tree look like a streak when a moving rider looks sharp?",
    answer:
      "The camera turned with the rider. During the exposure the rider stayed in nearly the same place in the frame while the tree’s image moved across it.",
    sources: [
      {
        label: "Canon · How to get a panning effect",
        url: "https://www.usa.canon.com/learning/training-articles/training-articles-list/how-do-i-get-a-panning-effect",
      },
      shutter,
    ],
  },
  {
    id: "stream",
    art: 2,
    trail: "Photography",
    title: "One stream, two shots",
    keywords: "water waterfall waterfalls river stream long exposure silk photography shutter",
    intro: "Freeze the water in one photo. Let it turn to silk in the next.",
    simple:
      "A very quick picture can catch individual drops of water. Give the camera more time and each drop leaves a longer trail.",
    body: "There are two good reasons to put a rock in your picture of moving water. It can frame the stream. It can also tell you whether your camera moved.\n\nA short exposure can catch a splash in midair. Lengthen it, and each patch of white foam traces a path downstream. The paths overlap until the water looks almost solid.\n\nSet the camera on a firm surface and look closely at the rock in each photo. If it stays crisp while the water changes, you have isolated the motion of the water. If the rock smears too, check how steady the camera was.",
    deep: "In bright light a long exposure can wash out the white highlights. Reducing the aperture or using a neutral-density filter cuts the light arriving at the sensor and lets you expose for longer. A dimmer scene is another way to run the experiment.",
    tryIt:
      "Photograph running water from a tap against a dark background. Keep the camera dry and still. Try a quick exposure and a slow one, keeping the tap in the frame.",
    question: "What does a sharp rock tell you in a photo of silky water?",
    answer:
      "It is evidence that the camera stayed reasonably still. The flowing water moved relative to the camera during the exposure.",
    sources: [
      {
        label: "Nikon · The joy of long exposures",
        url: "https://www.nikonusa.com/learn-and-explore/c/tips-and-techniques/the-joy-of-long-exposure-photography",
      },
      shutter,
    ],
  },
  {
    id: "phases",
    art: 3,
    trail: "Night sky",
    title: "Where does the crescent go?",
    keywords: "moon phase phases crescent sky stars space lunar orbit astronomy sun sunlight",
    intro:
      "A half moon has just as much daylight on it as a full moon. Change where you stand, and the mystery begins to unravel.",
    simple:
      "The Sun lights one side of the Moon. As the Moon travels around us, we see more or less of that bright side.",
    body: "Hold a ball beside a lamp in a dim room. From one side the ball looks bright. From the other you see mostly darkness. Walk around it and a narrow crescent grows into a bright disk. The lamp never changed.\n\nOn an ordinary night the same geometry gives us the phases of the Moon. Sunlight illuminates roughly half the lunar globe. As the Moon orbits Earth, our line of sight changes relative to the direction of the Sun.\n\nAt first quarter we see about half of the disk lit up. The word quarter tells you how far through the phase cycle the Moon has traveled since new moon.",
    deep: "A lunar eclipse occurs when the Moon passes through Earth’s shadow. The Moon’s orbit tilts relative to the plane of Earth’s orbit around the Sun. That tilt lets it pass above or below the shadow during most full moons.",
    tryIt:
      "Use a ball and a lamp. Can you make the ball look like a thin crescent while keeping your own shadow off it?",
    question: "At first quarter, how much of the whole Moon is sunlit and how much of the visible disk looks bright?",
    answer:
      "About half the globe is sunlit. About half the disk we see looks bright too. The latter fraction varies through the month.",
    sources: [
      moon,
      { label: "NASA Science · Top Moon questions", url: "https://science.nasa.gov/moon/top-moon-questions/" },
    ],
  },
  {
    id: "turn",
    art: 3,
    trail: "Night sky",
    title: "The Moon’s hidden turn",
    keywords: "moon spin orbit rotate rotation tidal locking dark side astronomy",
    intro: "To keep the same face turned toward Earth, the Moon has to spin. You can see why with a chair.",
    simple:
      "Walk all the way around a chair while always looking at it. You turn your body all the way around too. The Moon does something similar.",
    body: "Put a chair in the middle of a room. Stand in front of it facing the seat. Walk a circle around it, keeping your chest pointed toward the chair. Stop on the opposite side and look at the wall behind the chair. You now face the other way.\n\nFinish the circle. You made one trip around the chair and one turn around your own axis. The Moon does much the same thing as it orbits Earth. The time it takes to spin once matches the time it takes to orbit once.",
    deep: "Astronomers call this synchronous rotation. The far side of the Moon gets sunlight too. At new moon, much of the far side faces the Sun while the near side faces away from it.",
    tryIt:
      "Repeat the walk while facing a fixed wall. Imagine a person sitting in the chair. At what point would they see your back?",
    question: "If the Moon stopped spinning while continuing to orbit, would we always see the same face?",
    answer:
      "No. A fixed direction in space would point away from Earth for part of each orbit. The matching rotation is what keeps nearly the same face in view.",
    sources: [{ label: "NASA Science · Tidal locking", url: "https://science.nasa.gov/moon/tidal-locking/" }, moon],
  },
  {
    id: "canals",
    art: 4,
    trail: "Cities",
    title: "A city drawn in water",
    keywords: "italy venice canal canals lagoon island islands gondola cities city history architecture travel",
    intro:
      "Look at a map of Venice. Imagine the water is ink and the paper is land. The streets appear in two different colors.",
    simple:
      "Venice grew on many little islands. Bridges let you walk from one to another. Boats use the water between them.",
    body: "Imagine carrying a heavy table across Venice. You could find a route on foot, crossing bridges. Or you might move it by boat, stopping at a doorway on a canal. Each route makes sense on a different map of the same city.\n\nUNESCO describes Venice as a city built on 118 small islands. The channels between them became routes for movement and trade. Along the Grand Canal, grand buildings turn their faces toward the water.\n\nThat pattern gives you a clue about how people arrived. To understand the front of a building here, imagine approaching it by boat.",
    deep: "UNESCO’s World Heritage listing includes the lagoon as well as the city. That boundary is instructive. Tides, sediment and the routes across shallow water are part of the setting that shaped what people could build and maintain.",
    tryIt:
      "On a map of Venice find the Rialto Bridge. Trace a route that a pedestrian could take and one a boat could follow. Where do their paths cross?",
    question: "Why would a Venetian palace put an important entrance on a canal?",
    answer:
      "A canal was a route for arriving by boat and moving goods. A water entrance could function like a street entrance in another city.",
    sources: [venice],
  },
  {
    id: "color",
    art: 5,
    trail: "Living things",
    title: "A change of skin",
    keywords: "octopus octopuses squid animal color change camouflage biology sea ocean marine nature",
    intro: "An octopus can change the pattern on its skin by pulling on tiny bags of pigment.",
    simple:
      "Imagine a tiny dot of color that can stretch into a big spot. An octopus has many of these in its skin. Little muscles stretch them to show more color.",
    body: "Draw a small dark dot on a rubber band. Stretch the band. The dot takes up more room even though you have added no ink.\n\nAn octopus has pigment-bearing structures called chromatophores. Tiny muscles arranged around a pigment sac can pull it outward. The colored area spreads. When the muscles relax, it shrinks again.\n\nBy controlling these structures across its body, the animal can reveal patches, bands and spots in changing patterns.",
    deep: "Pigment is only part of this picture. Some cephalopods also have structures that reflect light. The light that reaches your eye can depend on which wavelengths a layer reflects and how much of it the pigments above let through.",
    tryIt:
      "Shade one square in a grid. Now shade the eight squares around it the same color. Step back. How does changing the colored area change the pattern you see?",
    question: "How could an octopus reveal more pigment without producing new pigment?",
    answer: "Muscles can spread an existing pigment sac over a larger area. More of its color is visible.",
    sources: [sea],
  },
  {
    id: "pollen",
    art: 6,
    trail: "Living things",
    title: "The passenger on a bee",
    keywords: "bee bees garden gardening pollen pollination flower plants flowers insect pollinators nature",
    intro: "A bee goes looking for food. A flower gets a delivery.",
    simple:
      "When a bee visits a flower, tiny grains of pollen may stick to its body. Some can rub off on another flower in just the right place.",
    body: "Picture a bee landing on a flower. It brushes past the anthers, the parts that produce pollen. Some of the grains cling to the bee.\n\nA few moments later the bee visits another flower. If some pollen lands on the receptive part, called the stigma, a transfer has taken place. Botanists call that transfer pollination.\n\nA visit is an opportunity. To know whether pollination actually happened, you need to know what touched what.",
    deep: "Pollination and fertilization are separate events. In flowering plants a compatible pollen grain on a receptive stigma can grow a pollen tube. That opens the way for fertilization and ultimately seed development.",
    tryIt:
      "Watch a flower from a little distance. Which parts does a visiting insect brush against as it arrives and leaves?",
    question: "Does seeing a bee land on a flower prove that the flower received pollen?",
    answer:
      "No. The bee needs to leave pollen on the stigma. Landing alone does not tell you whether that transfer happened.",
    sources: [pollen],
  },
  {
    id: "horn",
    art: 7,
    trail: "Music",
    title: "A longer road for sound",
    keywords: "sound pitch horn music air valve tubes brass instrument instruments",
    intro: "Watch a horn player press one small lever. Inside the instrument, the air takes a detour.",
    simple:
      "A horn contains long tubes. Pressing a lever can send the air through extra tubing. A longer path helps the player make lower notes.",
    body: "Trace a horn’s tubing with your eyes. Most of that elegant brass coil has a very practical job. It fits a long path into the space between a musician’s hands.\n\nWhen the player presses a lever, a valve turns inside the instrument. The valve can connect an extra loop of tubing into the air path. The instrument is now acoustically longer.\n\nFor the same mode of vibration that extra length lowers the pitch. Release the lever and the shorter route becomes available again.",
    deep: "The vibrating air in a given tube can support several resonances. A musician can switch between them with the lips and air stream. Valves give the musician several different sets of resonances to choose from.",
    tryIt:
      "Draw one path from a mouthpiece to a bell. Add a longer side loop with a switch at its entrance. Trace the two routes with your finger.",
    question: "How can pressing a lever lower the pitch without moving the bell?",
    answer:
      "A valve can route air through an extra loop. Increasing the effective tube length lowers the pitch for a given resonance mode.",
    sources: [
      {
        label: "Yamaha · Inside the horn",
        url: "https://www.yamaha.com/en/musical_instrument_guide/horn/mechanism/mechanism003.html",
      },
    ],
  },
];
