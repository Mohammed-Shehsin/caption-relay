# Caption Relay

Translate speech from a Chrome tab or shared computer audio into subtitles. The default engine runs inside Chrome. Audio stays on the device. First use downloads multilingual Whisper Tiny and, for targets other than English, a larger M2M-100 translation model. Allow time and disk space for both. Subsequent sessions reuse Chrome's cached models.

## Install and use

1. Download **CaptionRelay-Chrome.zip** from the release, extract it, open `chrome://extensions`, enable **Developer mode**, and select **Load unpacked** on the extracted folder containing `manifest.json`. To build the same ZIP from source, run `python scripts/bundle.py` from the repository.
2. Open the media tab, click the extension, choose your subtitle language, and click **Start captions**. The recognizer selects the spoken language from the audio.
3. For a desktop player, choose **Computer audio**, select a surface with **Share system audio**, and click **Float captions**. This includes other apps playing on that output. Keep the desk open or minimized. Close it or click **Stop captions** to end capture.
4. Use **Processing settings and speech test** to check the included English recording. Short phrases, singing, instrumental music and protected playback can reduce accuracy or yield silence.

## Version 2.1

On a media tab, Caption Relay first looks for accessible HTML subtitle or caption tracks with language metadata. It prefers a track in the target language, then the active track. It translates other supported tracks on-device. Cue changes follow the player clock, including pauses and seeks. A slow translation may miss a short cue. Embedded and custom players can expose only audio to the extension. Audio recognition starts when an accessible track is unavailable.

Choose **Spoken language** before starting to override automatic recognition. The option applies to captured audio. Update self-hosted servers for source-language overrides. Audio delay is measured from the end of the last above-threshold audio frame to the result reaching the desk, including segmentation and inference.

## Timing

Continuous audio is submitted after at most 2.8 seconds. Short utterances close after 260 ms of silence. After 1.4 seconds, a 100 ms pause can close a phrase. One pending phrase is retained during inference. Changing subtitle language or seeking in an accessible top-level media element invalidates old results. The desk reports estimated delay since the last voiced frame. Recognition, translation and network transit add to the segmentation delay. Slow devices may skip phrases.

## Shared VM

On a Linux VM with Docker Compose, point a DNS hostname to the VM and allow inbound TCP 80 and 443. From the repository create a private configuration and launch the service:

```sh
umask 077
printf 'CAPTION_DOMAIN=%s\nCAPTION_TOKEN=%s\n' captions.example.org "$(openssl rand -hex 32)" > .env
docker compose up -d --build
docker compose logs -f engine
```

Replace the example hostname first. When the engine reports Ready, give authorized users the HTTPS origin and access code privately. Enter both under **Processing settings and speech test**, choose **Save settings**, then run the test. The browser remembers the code locally. Clearing the address and saving switches back to on-device processing. Caddy terminates HTTPS and verifies the bearer token. Only the gateway ports are published. The CPU engine handles one inference at a time and may report busy under simultaneous load. The model volume survives restarts. Rotate the token in the private environment file and recreate the gateway to revoke access. No shared service is operated by this repository.

The optional Windows helper remains compatible at `http://127.0.0.1:43175` with an empty access code. Shared-server mode sends the selected audio and target language to the configured operator. The supplied server processes audio in memory.

## Development

Run `node tests/timing.cjs` to check phrase timing. The extension includes a floating desk, an in-page overlay and a native fullscreen subtitle track. Local inference uses quantized models through a packaged Transformers.js and ONNX Runtime worker. Model assets come from Hugging Face. The bundle script verifies the runtime's npm integrity digest.
