[![A road sign with the word "Pause" crossed out](.github/banner.svg)](https://hubendubler.github.io/unpause/)

# Unpause

Forgot to press resume on your Wahoo ELEMNT? Unpause gets the missing kilometres back.

**Use it at [hubendubler.github.io/unpause](https://hubendubler.github.io/unpause/)**

A paused ELEMNT keeps recording, but stores those seconds in a way that other software skips. Unpause finds the part you actually rode, lets you correct the pause on a timeline and a map, and saves a repaired `.fit` file. It also finds long stops where you forgot to press pause.

Everything runs in your browser, and your ride is never uploaded. The page can only connect to the map service, and only does so if you switch on the street map.

[How Unpause works](https://hubendubler.github.io/unpause/how-it-works/) explains the files, the repair and the code, with drawings and examples to try.

## Limits

- Wahoo ELEMNT only. Garmin and phone recordings contain nothing from inside a pause.
- Restored calories, climbing and power are estimates based on the rest of the ride.
- Not tested yet: Safari on iPhone, and uploading repaired files to Strava or Garmin Connect.

## Development

```sh
npm ci           # needs Node 22.12 or newer
npm run dev      # the explanation is at /how-it-works/
npm test
npm run build    # writes each page as a single self-contained file to dist/
```

- `src/core` reads and writes `.fit` files and finds forgotten pauses. It has no dependencies.
- `src/engine` runs the core in a web worker and prepares the data for the page.
- `src/ui` is the page: `page` contains the components, `timeline` and `map` the drawings.
- `src/demo` creates made-up rides for the start page and the tests.
- `how-it-works` is the page that explains the code. It quotes the current source files, and the build fails if it can't find a quoted line any more.
- `build` contains the plugins for Vite.

The code is formatted with [Prettier](https://prettier.io). Every push to `main` is tested and deployed to GitHub Pages.

Never commit a real ride, because it shows where you live. Git ignores `.fit` files, and the tests generate their own.

## Credits

Map data © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors, tiles by [OpenFreeMap](https://openfreemap.org) and [OpenMapTiles](https://openmaptiles.org). The fonts are Sofia Sans and D-DIN, both under the SIL Open Font License. Unpause is not affiliated with Wahoo Fitness.

## License

[MIT](LICENSE). The terms of the libraries and fonts are at the end of each built page.
