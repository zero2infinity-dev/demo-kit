// The demo, scene by scene: what is said, and what happens on screen meanwhile. `demo record <name>` records one
// scene alone, so each scene should get to where it starts by itself (h.goto, or data made through h.api).
//
// h.say(text, actions)   says a line while `actions` run; the next line waits until it has been heard
// h.click / move / type / press / select / drag / scroll / spot   with a visible cursor; targets are locators
// h.until(locator) / h.offCamera(fn)   waits that are cut out of the video
// h.chapter(text) / h.title(heading, sub) / h.untitle()
// h.stage([...]) / h.onStage(id, find) / h.origin(name)   several screens side by side (a computer and phones)
// h.api(method, path, body) / h.data / h.state / h.expect

const intro = {
  name: "intro",
  async run(h, page) {
    await h.offCamera(async () => {
      await h.goto("/");
      await h.title("My app", "What it's for, in a few words");
    });
    await h.say("This is my app. In two minutes, here's what it does.");
    await h.untitle();
    await h.say("It starts on its home page.", async () => {
      await h.spot(page.locator("main"), 3);
    });
  },
};

const outro = {
  name: "outro",
  async run(h) {
    await h.title("My app", "Where to get it");
    await h.say("That's my app.");
    await h.wait(1);
  },
};

export default [intro, outro];
