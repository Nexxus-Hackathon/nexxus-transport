# On-board passenger counter

A small Python program that runs inside the bus. It looks at the door with a camera, counts the people who cross
a line (in is a boarding, out is an alighting) and sends only the numbers to the API. No image is stored or sent.

It is written for the Coral Dev Board (Python 3.7 or newer) and also runs on any laptop, with a recorded video or
with made-up people, so the rest of the system can be tested before the hardware is ready.

```
camera or video -> person detector (TensorFlow Lite) -> tracker -> counting line -> events
                                                                                      |
                                           API  <- upload with retry <- queue on disk (SQLite)
```

## Try it without a camera

Only Python is needed (no package to install). With the API running on your machine:

```bash
cd edge
python3 -m counter --source synthetic --api http://localhost:3000/api --vehicle bus-1
```

Made-up people cross the line every two seconds. Open the operator panel and watch the occupancy of `bus-1` change.
Stop with Ctrl+C.

## Try it with a recorded video

This needs OpenCV, NumPy and a TensorFlow Lite runtime:

```bash
pip install opencv-python-headless numpy ai-edge-litert
```

Get a detection model (SSD MobileNet v2 trained on COCO, from the Coral test data) and a sample video of people
walking (from the OpenCV samples):

```bash
mkdir -p models
curl -L -o models/ssd_mobilenet_v2_coco_quant_postprocess.tflite \
  https://raw.githubusercontent.com/google-coral/test_data/master/ssd_mobilenet_v2_coco_quant_postprocess.tflite
curl -L -o models/vtest.avi https://raw.githubusercontent.com/opencv/opencv/4.x/samples/data/vtest.avi

python3 -m counter --source models/vtest.avi --model models/ssd_mobilenet_v2_coco_quant_postprocess.tflite \
  --line 0.55 --threshold 0.4 --preview preview.jpg --api http://localhost:3000/api
```

`--preview preview.jpg` saves one annotated frame per second (the line, the band around it, the people found and
the totals). Open the file to check where the line is. It is a calibration aid: the file stays on the device and
the option is off by default.

## Placing the line

| Option | Meaning | Default |
|---|---|---|
| `--line` | Position of the line, from 0 to 1 | `0.5` |
| `--axis` | `y` for a horizontal line, `x` for a vertical one | `y` |
| `--inside` | Side of the bus interior: `after` is below (or right of) the line, `before` is the other side | `after` |
| `--margin` | Half width of the band around the line. A person is counted only after leaving one side of the band and reaching the other, so standing on the line is not counted twice | `0.05` |
| `--threshold` | Minimum score for a detection to count as a person | `0.5` |
| `--max-distance` | How far a person may move between two frames and still be the same person | `0.2` |
| `--max-missed` | Frames a person may go undetected before being forgotten | `8` |

Run `python3 -m counter --help` for the full list.

## Without internet

Every event is written to a SQLite file (`--db`, default `counter.db`) before any attempt to send it. If the
connection drops or the device is switched off, nothing is lost: the pending events go out, oldest first, when the
API answers again. The wait between attempts doubles after each failure, up to one minute.

Each event has an id created on the device. The API ignores an id it has already seen, so sending the same event
again is always safe.

| API answer | What the counter does |
|---|---|
| 200 | Marks the events as sent |
| 400 | The content was refused. The events are sent one by one and only the refused ones are set aside (they stay in the file) |
| 401, 403 | Wrong token. Events stay in the queue. Check `--token` or the `COUNTER_TOKEN` variable |
| 404 | The address or the vehicle is wrong. Events stay in the queue. Check `--api` (it ends in `/api`) and `--vehicle` |
| anything else, or no answer | Events stay in the queue and the counter tries again later |

When nobody crosses the line, the counter sends an event with zero people every two minutes (`--heartbeat`), so the
API can tell a quiet door from a counter that is switched off.

If the API was started with `COUNTER_TOKEN`, give the same value to the counter through the environment, not on
the command line, so it does not end up in the shell history:

```bash
COUNTER_TOKEN=... python3 -m counter --source 0 --model models/... --api https://...
```

## On the Coral Dev Board

The board used came with Mendel Linux 5.3, Python 3.7.3, `tflite_runtime` 2.5 and the Edge TPU runtime. OpenCV is
not installed.

1. Copy the `edge` folder to the board.
2. Install OpenCV. The Mendel package repositories no longer answer, so `python3-opencv` (OpenCV 3.2.0) comes from
   the Debian buster archive. This does not change the board's configuration, because the source list is passed
   on the command line:

   ```bash
   echo "deb [arch=arm64] http://archive.debian.org/debian buster main" > /tmp/debian-buster.list
   OPTS="-o Dir::Etc::sourcelist=/tmp/debian-buster.list -o Dir::Etc::sourceparts=- -o APT::Get::List-Cleanup=0 -o Acquire::Check-Valid-Until=false"
   sudo apt-get $OPTS update
   sudo apt-get $OPTS install python3-opencv
   python3 -c "import tflite_runtime, cv2"
   ```
3. Use the model compiled for the Edge TPU (file name ending in `_edgetpu.tflite`). With that name, the counter
   loads the accelerator by itself; `--edgetpu on` makes it fail instead of falling back to the CPU.

   ```bash
   curl -L -o models/ssd_mobilenet_v2_coco_quant_postprocess_edgetpu.tflite \
     https://raw.githubusercontent.com/google-coral/test_data/master/ssd_mobilenet_v2_coco_quant_postprocess_edgetpu.tflite
   ```
4. On the board, a USB webcam is `/dev/video1`, so use `--source 1`. `/dev/video0` is the board's own camera
   connector. `v4l2-ctl --list-devices` shows which is which.
5. The board has no battery clock. Booted without internet, its clock falls back to February 2024, and the count
   events carry the board's time. Set the clock (`sudo date -s "YYYY-MM-DD HH:MM:SS"`) or let the board reach the
   network before counting.
6. Run with `--preview preview.jpg` once, copy the image to a laptop and adjust `--line`, `--axis` and `--inside`.
7. Run the counter, for example:

   ```bash
   python3 -m counter --source 1 --model models/ssd_mobilenet_v2_coco_quant_postprocess_edgetpu.tflite \
     --line 0.55 --api http://<API address>:3000/api --vehicle bus-1
   ```

The log prints the frames per second every ten seconds.

### Measured on the board

| What | With the Edge TPU | On the board's CPU |
|---|---|---|
| Detection only, per frame (26 Nov 2026) | 14.7 ms (about 68 frames/s) | 285.6 ms (about 3.5 frames/s), about 19 times slower |
| Whole counter on `vtest.avi`, 795 frames of 768x576, sending to the API on a laptop (29 Nov) | 27.7 frames/s | 3.3 frames/s, about 8 times slower |
| Live USB webcam, 640x480, API with PostgreSQL on a laptop (2 Dec) | 22.9 frames/s in good light, 10.6 frames/s in a dimmer room | not measured |

- With the accelerator, the limit becomes reading and resizing the video on the CPU.
- Board temperature on the video run: 52 C idle, 62 C before and 64 C after the accelerated run. The fan starts at 65 C.
- During the accelerated video run two uploads failed ("connection reset", "timed out"). The offline queue
  delivered every event afterwards.
- Corridor clip, 64 s, 360x640 at 15 frames/s, people walking toward and away from the camera one at a time, vertical
  line (`--axis x --line 0.6 --inside after`): the board with the Edge TPU and a laptop on CPU both counted 4 entries
  and 5 exits, equal to the hand count. The board ran it at 33.8 frames/s. It is one clip with few people, one at a
  time: it shows that the chain works and is not an accuracy figure.
- Live run in a library corridor (9 Dec), 16 minutes, 52 passages counted by hand from a phone video: 30 of 32 one
  way and 19 of 20 the other, 5% to 6% off on the totals. Passage by passage, 12 were missed and 9 counts had no
  passage, for people alone and in groups alike; 8 passages along the corridor gave 3 false counts. The camera
  looked along the corridor, not across a door. Details in the main README, under "Measured on the board".

## Measuring accuracy with recorded videos

`counter.validate` compares the automatic count with a hand count of phone videos, and gives the error per
condition with one command. The detector runs once per video; the counting line can then be changed and the count
redone from the saved detections, without filming again and without running the detector again.

**What to film.** Short clips of people walking through a doorway, with the phone fixed in one place for the whole
clip. Clips filmed from the same camera position belong to one *setup* (they share one line setting). Vary what you
want to measure, for example few or many people, people walking together, daylight or dim light, and write down
the condition of each clip. Watch each clip and count by hand how many people boarded (crossed into the bus) and
alighted (crossed out).

Videos of people never go into the repository: keep them in a `clips/` folder at the repository root (git-ignored,
as are video files anywhere in it) or outside it.

**The manifest.** A CSV file with a header. Video paths are relative to the manifest's folder. A file exported by
Excel or Google Sheets works as it is: comma, semicolon or tab between the columns, a decimal comma in `line` and
`margin`, UTF-8 or Windows-1252. Column names are not case-sensitive. A column the tool does not know, or a row with
more cells than the header, is an error, so a typo is never silently ignored.

| Column | Meaning |
|---|---|
| `video`, `boarded`, `alighted` | Required: the file and your hand count (whole numbers, 0 or more) |
| `condition` | What the clip shows; one table row per condition (default `geral`) |
| `setup` | Camera position; clips of one setup share one line (default `padrao`) |
| `axis`, `line`, `inside`, `margin` | Optional per-row line, same meaning as in "Placing the line". Not allowed with `--sweep` or `--holdout` |
| `notes` | Free text, ignored |

The same file may appear in more than one row only with a different line in each row, to compare lines on one
clip: it is detected once, and its passages enter the totals once per row (the report says so). The same file twice
with the same line is an error, because every passage would be counted twice.

```csv
video,boarded,alighted,condition,setup,notes
door-a-1.mp4,4,1,few people,door-a,
door-a-2.mp4,12,9,crowded,door-a,two groups
door-b-1.mp4,3,3,few people,door-b,second phone position
```

**The three commands.** Run them from the `edge` folder (on Windows, `python` or `py -3` in place of `python3`).
`--model` is needed only the first time (or when a video,
the model or `--threshold` changes); after that the saved detections are used and neither the model nor the video
is opened. Every frame of the video is used, as in `python3 -m counter --fast`.

```bash
# 1. the line you give (the same options and defaults as the counter)
python3 -m counter.validate --manifest ../clips/manifest.csv --model models/ssd_mobilenet_v2_coco_quant_postprocess.tflite --line 0.55

# 2. try the line from 0.20 to 0.80 on both axes, and use the best one for each setup
python3 -m counter.validate --manifest ../clips/manifest.csv --sweep

# 3. cross-validation: count each clip with a line tuned on the other clips of its setup
python3 -m counter.validate --manifest ../clips/manifest.csv --holdout
```

`--sweep` picks, for each setup, the line with the smallest total absolute error. That line was tuned on the same
clips it is measured on, so the table is optimistic and the tool prints a warning saying so. `--holdout` is the
figure to quote: the clip being counted never takes part in choosing its line. A setup with a single clip cannot be
cross-validated and is left out of that table, with a note.

Neither of them chooses `--inside`: which side of the line is the bus interior is a fact of the installation, not
a setting to tune. When the hand count has a clear direction (many more boardings than alightings, or the
reverse) and the automatic count matches it much better with the two exchanged, the report says so; pass
`--inside before` and run again.

`--stride 3` replays every third frame, to see what a lower frame rate does to the count: a clip recorded at 30
frames per second is then counted at 10. Pick the stride that brings the clips down to the frame rate the counter
logs on the board. Run it without `--sweep` and `--holdout`, with the line given by `--line` (and `--axis`):
with either of them the line would be tuned again at the lower rate. `--per-video` adds one row per clip with its frames per second, frame count, resolution,
duration and the line used; `--format text|markdown|csv|json` and `--output FILE` choose how the report is written
(the file is UTF-8).

The exit code is 0 when the report was produced, 2 for a problem in the manifest or in the options (nothing is
processed) and 1 when the report could not be written to `--output` (it is still printed).

**Reading the table.** One row per condition, and a `TOTAL` row for all clips together.

| Column | Meaning |
|---|---|
| `Manual in/out`, `Auto in/out` | Your hand count and the automatic count, boardings and alightings |
| `Error in/out` | `abs(automatic - manual) / manual` over the totals of the row, in percent; `n/a` when the hand count is 0 |
| `Abs error` | Sum over the clips of `abs(automatic - manual)`, both directions, divided by the hand-counted passages. Misses and extra counts do not cancel here |
| `Diff in/out` | `automatic - manual`: negative means the counter missed people, positive means it counted too many |
| `Net drift` | `(automatic in - automatic out) - (manual in - manual out)`: how far the people on board would drift over the day |

`Error in/out` are pooled, so a miss in one clip can cancel an extra count in another. `Abs error` is the figure
that cannot hide that, and `--per-video` shows where each miscount happened.

**What is saved.** The detections go to `.validate-cache/` beside the manifest (or `--cache DIR`). The files hold
numbers only: for each frame, the boxes as `[x1, y1, x2, y2]` between 0 and 1, plus the video's file name, size
and modification time, the frames per second, frame count, image size, threshold, and the name and SHA-256 of the
model file. No image is ever written.

## Tests

```bash
python3 -m unittest discover -s edge -t edge        # from the repository root
```

The tests use only the standard library and a stand-in API that runs on the same machine, so they need no
network, camera or model, and finish in under a second. The test names are the scenarios of the spec.

## What was tested

| | |
|---|---|
| Tracker, line, events, queue and upload | Automated tests (`unittest`). The 30 tests passed on the board's Python 3.7.3 on 29 November 2026 |
| Python 3.7 compatibility | CI runs the tests and checks the code statically with `vermin` for 3.7 and newer |
| Detector | Run on the board with the Edge TPU and on its CPU, and on a laptop CPU, with the model above and the OpenCV sample video: people are found and counted |
| Whole chain | Counter sending to the real API, with made-up people, with the sample video and with a USB webcam |
| Coral Dev Board | Edge TPU, the sample video, a corridor clip and a live USB webcam indoors (see "Measured on the board") |
| Counting accuracy | One live run in a library corridor (see "Measured on the board"). Not measured at a bus door |

## Known limits

- The tracker links detections by distance only. People who walk very close together, or a detector that misses
  the same person for many frames, can produce a wrong count. The margin and the miss tolerance reduce this but do
  not remove it.
- The model is a general object detector, trained on side views of people. A camera looking straight down at the
  door may need a different model or a different camera angle.
- One camera counts one door.
- If the camera disconnects, the counter stops with "The camera stopped sending frames" and has to be started again.
  There is no reconnect and no service unit in the repository.
- In a dimmer room the USB webcam delivered about 10 frames/s on the board, against about 23 in good light.
