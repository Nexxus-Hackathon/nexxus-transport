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

**Not tested on the board yet.** The steps below are the plan for the first session with the hardware. What has
been run so far is listed under "What was tested".

1. Copy the `edge` folder to the board.
2. Check that Python can import the runtime and OpenCV: `python3 -c "import tflite_runtime, cv2"`. If OpenCV is
   missing, install it with `sudo apt-get install python3-opencv`.
3. Use the model compiled for the Edge TPU (file name ending in `_edgetpu.tflite`). With that name, the counter
   loads the accelerator by itself; `--edgetpu on` makes it fail instead of falling back to the CPU.

   ```bash
   curl -L -o models/ssd_mobilenet_v2_coco_quant_postprocess_edgetpu.tflite \
     https://raw.githubusercontent.com/google-coral/test_data/master/ssd_mobilenet_v2_coco_quant_postprocess_edgetpu.tflite
   ```
4. Find the USB camera with `v4l2-ctl --list-devices` and pass it as `--source` (for example `/dev/video1`).
5. Run with `--preview preview.jpg` once, copy the image to a laptop and adjust `--line`, `--axis` and `--inside`.
6. Measure: frames per second in the log (printed every ten seconds), and a manual count against the counter for
   the same passages. The accuracy number of the project comes from this step, not from the sample video.

## Tests

```bash
python3 -m unittest discover -s edge -t edge        # from the repository root
```

The tests use only the standard library and a stand-in API that runs on the same machine, so they need no
network, camera or model, and finish in under a second. The test names are the scenarios of the spec.

## What was tested

| | |
|---|---|
| Tracker, line, events, queue and upload | 29 automated tests, run on Python 3.13 and 3.8 |
| Python 3.7 compatibility | Checked statically with `vermin` (the CI repeats this check). Not run on a real 3.7 |
| Detector | Run on a laptop-class CPU with the model above and the OpenCV sample video: people are found and counted |
| Whole chain | Counter sending to the real API, with made-up people and with the sample video |
| Coral Dev Board, Edge TPU, USB camera on the board | Not tested |
| Counting accuracy at a real bus door | Not measured |

## Known limits

- The tracker links detections by distance only. People who walk very close together, or a detector that misses
  the same person for many frames, can produce a wrong count. The margin and the miss tolerance reduce this but do
  not remove it.
- The model is a general object detector, trained on side views of people. A camera looking straight down at the
  door may need a different model or a different camera angle.
- One camera counts one door.
