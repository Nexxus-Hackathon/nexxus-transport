# Nexxus

**Shows, at the stop and before boarding, how full the next buses are. The count is made inside the bus by a small camera device that sends only numbers, never images.**

A passenger who uses a wheelchair, travels with a child or cannot stand for long needs to know whether the next bus has room, and whether waiting a few minutes for the following one is the better choice. Operators, in turn, usually learn how full their buses were long after the trip. This project counts the people who board and alight at the door, on a low-cost board that runs the detection itself, and publishes the occupancy in three places: a screen at the stop, a panel for the operator and a standard open-data feed.

Built for the [2027 WFEO Hackathon on Sustainable Transport Engineering](https://worldengineeringday.net/hackathon/), Challenge 3: Smart, Digital and Data-Driven Transport.

**Demo: [https://wfeo.nexxus.earth](https://wfeo.nexxus.earth)**

| | |
|---|---|
| ![Operator panel with the occupancy of two buses, the weather and the counts received](docs/panel.png) | ![Stop display: the next bus as a block coloured by how full it is, the bus after it, the suggestion to wait in a full-width band and the strip of the route with both buses](docs/stop.png) |
| **Operator panel.** Occupancy of each bus, the counts as they arrive (with the delay of the ones that waited in the offline queue), the weather stored with each count, and the text of the SMS a passenger would receive. | **Stop display.** Made to be read from a distance, in a typeface designed for low vision (Atkinson Hyperlegible). The panels are frosted glass over a dark graphite background; the next bus takes the colour of its occupancy, with the minutes in large type. Occupancy is drawn as four people and written out ("Standing room only", "6 on board, 4 seats"), so it does not depend on colour. The suggestion to wait or board runs across the screen, with a Listen button that reads the board aloud, and a strip of the route shows where both buses are. It fills a landscape monitor, a portrait kiosk and a phone. |

## What is in the prototype

- **On-board counter** (`edge/`): person detection with TensorFlow Lite, a tracker and a counting line. It has run on the Coral Dev Board with the Edge TPU. Events are written to disk before being sent, so a bus without signal loses nothing. See [`edge/README.md`](edge/README.md).
- **API** (`apps/api`): receives the counts, ignores repeated ones, keeps the occupancy of each bus and stores the weather at the moment of each count.
- **Stop display** (`apps/web`, `#/ponto/<stop id>`): the next bus in large type with its occupancy, the bus after it, the suggestion to board or wait, a strip of the route with the position of each bus, and the weather. A Listen button reads the board aloud with the browser's own speech synthesis; it is hidden where the browser has none. Screen readers hear the suggestion when it changes.
- **Operator panel** (`apps/web`, `#/painel`): occupancy of each bus, the counts as they arrive, links to the screen of each stop, and the text of the SMS a passenger would receive.
- **Both screens** are in Portuguese and English and fit a phone. The operator panel follows the system's light or dark theme; the stop display is always dark, like the passenger information signs it stands for.
- **Example mode**: the front end can run alone in the browser with the demo data, with no API (`npm run dev:mock`).
- **GTFS-Realtime feed**: vehicle positions feed with `occupancy_status` and `occupancy_percentage` for each bus whose counter sent a recent count, so trip-planning apps that read this standard can show the same information. A bus with no counter, or with a counter that stopped sending, is listed without occupancy.

## Measured on the board

Measured on 26 and 29 November and 2 December 2026 on a Coral Dev Board (Mendel Linux, Python 3.7.3).

| What | With the Edge TPU | On the board's CPU |
|---|---|---|
| Detection only (SSD MobileNet v2, 300x300), per frame | 14.7 ms (about 68 frames/s) | 285.6 ms (about 3.5 frames/s) |
| Whole counter on the OpenCV sample video (795 frames, 768x576), sending to the API | 27.7 frames/s | 3.3 frames/s |
| Live USB webcam (640x480), sending to the API with PostgreSQL | 22.9 frames/s in good light, 10.6 frames/s in a dimmer room | not measured |

On a 64-second corridor clip with one person passing at a time, the board with the Edge TPU and a laptop CPU both counted 4 entries and 5 exits, equal to the hand count. The clip shows that the chain works; it is not an accuracy figure.

A 16-minute live run on 9 December 2026, with the USB webcam about 1.6 m high looking along a library corridor and the board sending to the API, was checked against a hand count made from a phone video of the same run. People walked in and out of a gap between shelves, alone and in groups of two to four.

| | Hand count | Board | Difference |
|---|---|---|---|
| Into the gap | 32 | 30 | 6% |
| Out of the gap | 20 | 19 | 5% |
| Walking along the corridor without using the gap | 8 passages | 3 counts | should be 0 |

On this run the board's `--inside` was set to the opposite side of the line from the one the hand count called inside, so the board's boardings are compared with the hand count's alightings and the other way round. Matching each hand-counted passage with a board count a few seconds before or after, 12 of the 52 passages were missed and 9 counts had no passage; on the totals they cancel out. Misses were not concentrated in groups: 5 of 20 people walking alone, 6 of 26 in groups of two to four, and 1 of 6 standing before crossing. The hand count's times are approximate and the board sends its counts in 5-second batches, so this passage-by-passage match is rough; the totals are exact. It is one run, indoors, with the camera looking along a corridor rather than across a bus door.

On dense-crowd public clips from the MOT16 benchmark, the distance-based tracker overcounted heavily (199 and 187 crossings counted against 79 and 35 by hand), showing that the current detector and tracker are not suited for crowded scenes with overlapping people.

The steps to repeat the measurements are in [`edge/README.md`](edge/README.md).

## How to run

With Docker:

```bash
git clone https://github.com/Nexxus-Hackathon/nexxus-transport.git
cd nexxus-transport
cp .env.example .env
docker compose up -d --build
```

Front end at http://localhost:8080 and API at http://localhost:3000/api. No key is needed: the weather comes from Open-Meteo, which is open, and can be switched off with `WEATHER=off`.

With Node 22 or newer instead of Docker:

```bash
npm install
npm run dev        # front end at http://localhost:5173, API at http://localhost:3000/api
npm run dev:mock   # front end only, with the demo data and no API
```

To see the occupancy change without any hardware, start the counter with made-up people (only Python is needed):

```bash
cd edge
python3 -m counter --source synthetic --api http://localhost:3000/api --vehicle bus-1
```

Then open `#/painel` (operator panel) or `#/ponto/terminal` (stop display) in the front end.

Tests:

```bash
npm test                                          # contract, API and front end
python3 -m unittest discover -s edge -t edge      # on-board counter
```

## Architecture

```
            in the bus                                   server                          who reads

 camera -> detector -> tracker -> line                +----------+        +--------------------------------+
                                   |                  |          | -----> | stop display (web, pt and en)  |
                                 events               |   API    | -----> | operator panel (web)           |
                                   |                  | (NestJS) | -----> | GTFS-Realtime feed (protobuf)  |
                         queue on disk (SQLite)       |          |        +--------------------------------+
                                   |                  +----------+
                                   +--- numbers only ----^   |  ^
                                        (HTTPS, retry)       |  +--- weather now (Open-Meteo)
                                                             v
                                                   memory or PostgreSQL
```

| Part | Technology | Role |
|---|---|---|
| `edge/counter` | Python 3.7+, TensorFlow Lite, OpenCV, SQLite | Counts boardings and alightings at the door and sends them, with an offline queue |
| `apps/api` | NestJS | Receives counts, computes occupancy, serves the stop board, the weather and the GTFS-Realtime feed |
| `apps/web` | React, Vite, TypeScript, TanStack Query | Stop display and operator panel |
| `packages/contract` | TypeScript | Data formats shared by front end and API, the occupancy rules and the simulation used in the demo |

## API

All routes are under `/api`.

| Method | Route | What it does |
|---|---|---|
| GET | `/health` | Says whether the API is up and where it keeps the data |
| GET | `/network` | The route, its stops and its vehicles |
| GET | `/vehicles` | Occupancy of each vehicle: people on board, percentage, level and age of the data |
| POST | `/counts` | Receives a batch of count events from a counter. A repeated event id is ignored |
| GET | `/counts` | The stored counts, newest first, with the weather at the time (`vehicleId`, `limit`) |
| GET | `/stops/:id/board` | The next two buses at a stop, with minutes, occupancy and the suggestion to board or wait |
| GET | `/weather` | The weather now at the configured place |
| GET | `/gtfs-rt/vehicle-positions` | GTFS-Realtime feed in protobuf. `?format=json` returns the same content as JSON |
| POST | `/dev/reset` | Clears the counts and restarts the demo clock. Switched off with `DEV_ROUTES=0`. With `COUNTER_TOKEN` set, needs the same `Authorization: Bearer` |

The occupancy levels follow the `OccupancyStatus` values of GTFS-Realtime (`EMPTY`, `MANY_SEATS_AVAILABLE`, `FEW_SEATS_AVAILABLE`, `STANDING_ROOM_ONLY`, `CRUSHED_STANDING_ROOM_ONLY`, `FULL`), computed from the people on board, the seats and the total capacity of the vehicle.

## Configuration

The variables live in the `.env` file at the root; the commented model is `.env.example`.

| Variable | Meaning |
|---|---|
| `COUNTER_TOKEN` | When set, only a counter that sends this value may post counts or reset the demo. Empty in production logs a warning |
| `VEHICLE_CAPACITY` | Seats and total capacity per vehicle, for a demo with few people (for example `bus-1:4:8`) |
| `WEATHER`, `WEATHER_LATITUDE`, `WEATHER_LONGITUDE` | Switches the weather on or off and sets its place |
| `DATABASE_URL`, `COMPOSE_PROFILES` | Turn PostgreSQL on. Without them the API keeps the data in memory |
| `DEV_ROUTES` | `0` switches off the demo reset route |

## Where the data comes from

- **Route, stops and vehicles**: invented for the demo (one circular route with six stops and two buses). They are not a real line.
- **Positions and minutes to arrival**: simulated from a clock that starts when the demo is reset. The prototype has no GPS.
- **Passenger counts**: whatever a counter sends. A bus that has never sent a count shows a simulated occupancy and is labelled as such on the screens. A bus whose counter stopped sending (no count for 10 minutes) shows "no recent data" and no occupancy level.
- **Weather**: [Open-Meteo](https://open-meteo.com/) forecast API, current conditions, licensed under CC BY 4.0.
- **Feed format**: [GTFS Realtime](https://gtfs.org/documentation/realtime/reference/), an open specification.

## Limitations

- Counting accuracy has been measured on one live run in a library corridor (5% to 6% off on the totals, with missed and extra counts that cancel out), not at a bus door or inside a bus.
- In dense crowds with overlapping people (tested on public MOT16 clips: 199 and 187 counted against 79 and 35 by hand), the distance-based tracker overcounts heavily.
- In a dimmer room the live webcam delivered about 10 frames/s, against about 23 in good light.
- If the camera disconnects, the counter stops and has to be started again. There is no reconnect and no service unit in the repository.
- In English mode the names of the stops stay in Portuguese, because they are data.
- The board has no battery clock: its time must be set, or it must reach the network, before counting.
- Positions and arrival times are simulated; only the occupancy can come from a real device.
- The occupancy of a bus is the running sum of boardings minus alightings since the last reset, so a counting error stays until then. There is no way yet to set a single bus back to zero at the terminal.
- The SMS is shown as text on the panel. No message is sent.
- The weather stored with a count is the one at the moment the count reached the server. For a count that waited in the offline queue, that is later than the moment the people were counted.
- The panel has no login.
- The Listen button uses the voice installed in the browser, so it depends on the device. There is no physical button, tactile paving or braille: those belong to a kiosk installed at the stop.
- The screens do not say whether a bus has a ramp or a free wheelchair space: that data does not exist yet.

## Use of AI

- **Code**: the first version of the prototype (contract, API, screens, on-board counter and tests) was written with Claude (Anthropic) from the idea chosen by the team and its draft specifications. The team reviewed it and changed it through pull requests on this repository, and ran the counter on the Coral Dev Board.
- **Research and text**: the comparison of the challenges, the research on costs and papers and the drafts of the documents were made with Claude. The numbers quoted have a source.
- **Person detection**: a pre-trained SSD MobileNet v2 model (COCO dataset), not trained by the team.
- **Images and voice**: no image or video was generated by AI. The pitch video narration will be recorded by a team member ([@laisgm](https://github.com/laisgm)) once the edited video is finalized — no synthetic voice is used.

## Team

| Person | Role |
|---|---|
| [@TeuszMAN](https://github.com/TeuszMAN) | On-board counter, Coral Dev Board and validation |
| [@Gabrielhyds](https://github.com/Gabrielhyds) | API, panels and public deployment |
| [@laisgm](https://github.com/laisgm) | Technical text |
| [@VitorBuenoOliveira](https://github.com/VitorBuenoOliveira) | Video and submission |

## Credits

- Weather data by [Open-Meteo.com](https://open-meteo.com/) (CC BY 4.0).
- [GTFS Realtime](https://gtfs.org/documentation/realtime/reference/) specification and the `gtfs-realtime-bindings` library, used in the tests to check that the feed can be decoded.
- SSD MobileNet v2 (COCO) detection model from the Coral test data, and the OpenCV sample video used to try the counter. Neither is stored in this repository.

## License

[MIT](LICENSE)
