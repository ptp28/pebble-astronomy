# Astronomy

A Pebble watchface that shows the time above a half globe, with your location marked and live day and night.

![New York, morning](store/screenshots/emery_1_new_york.png)
![London, night](store/screenshots/emery_3_london.png)
![Nairobi, after sunset](store/screenshots/gabbro_5_nairobi.png)

- Day, twilight and night follow the sun's real position.
- The sky is light while the sun is up at your location, and dark after sunset.
- Under the time: your coordinates or your time zone, chosen in the app settings.
- In time zone mode, or without location permission, no location is used.
- Your location goes only from your phone to your watch. The app declares no internet permission.

It runs on the Pebble Time 2 (`emery`) and Pebble Round 2 (`gabbro`), and is written in JavaScript with [Alloy](https://developer.repebble.com/guides/alloy/).

## Build

Install the [Pebble SDK](https://developer.repebble.com/sdk/) 4.44 or later, then:

```sh
pebble build
pebble install --emulator emery    # or gabbro
```

## Layout

| Path | What it does |
| --- | --- |
| `src/embeddedjs/main.js` | The watchface |
| `src/pkjs/index.js` | Phone side: location and settings |
| `config.html` | Settings page |
| `src/c/` | Starts the JavaScript engine and reads the time zone name |
| `src/embeddedjs/assets/world.bin` | The world map |
| `tools/make_map.py` | Makes the map from a relief image |
| `store/` | Store listing draft and screenshots |

## Map

`world.bin` was made from `world.rgb.tif`, a test image in [Datashader](https://datashader.org), which is under the New BSD license. See `tools/LICENSE-datashader.txt`.
