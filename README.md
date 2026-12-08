# Caption Relay

Live translated subtitles for a Chrome media tab or shared Windows audio. Choose the subtitle language and the local engine detects the language being spoken. Captions appear phrase by phrase on the website, in the caption desk, or in a floating window.

## Install on Windows

1. On GitHub, choose **Code → Download ZIP**, then extract the entire project into a folder you will keep. If you cloned the repository, open the project folder directly. The `extension` and `engine` folders belong together.
2. Use 64-bit Python 3.13 or 3.12. The launcher can also use 64-bit Python 3.11 or 3.10. If needed, install Python with its Windows launcher. [Python for Windows](https://www.python.org/downloads/windows/)
3. Double-click `Start-Captions.cmd`. The first run installs the Python dependencies and downloads about 645 MB of model files. Wait for **Ready** in the engine window. You can minimize it. Future launches use the downloaded copies.
4. Open `chrome://extensions` in desktop Chrome 116 or later. Turn on **Developer mode**, click **Load unpacked**, and select the extracted **extension** folder containing `manifest.json`. Pin **Caption Relay** from Chrome’s Extensions menu.

## Try it

**On a video or web player.** Open a tab with audible speech and click the Caption Relay toolbar icon on that tab. Choose **Chrome tab**, select **English**, **Polish**, **Malayalam** or another subtitle language, and click **Start captions**. You can change the language while the media plays. Clear spoken dialogue is a good first test.

**While working in another tab or app.** Click **Float captions** in the desk. Move the floating window where you want it and return to your work. The original source tab continues supplying audio. You can minimize the desk. Keep Chrome, the desk and the engine open for the session.

**With VLC or a desktop music player.** Open the desk, choose **Computer audio**, select your language, and click **Start captions**. In the Chrome picker choose **Entire screen**, enable **Share system audio** (sometimes labeled **Also share system audio**), and click **Share**. Play the media and click **Float captions**. This mode hears all shared Windows output, including other apps and notifications. Chrome displays its screen-sharing indicator. The extension disables the video track and processes only audio.

**To check the models.** In the desk choose **Polish**, expand **Local engine setup**, and click **Test with English speech**. The included clip says “Tomorrow morning we are taking the train to Krakow.” Look for **English → Polish** and a Polish sentence with that meaning. Choosing **Malayalam** runs the same clip through that language pair. The check sends the actual clip through the local models. You can also play `extension/sample.wav` in a desktop player to test the capture path.

Click **Stop captions** to release capture. Closing the desk also ends the session. A full navigation or closing the captured tab ends tab capture. To start on another website, click the toolbar icon on that tab. Close the engine window when finished.

## What to expect

| Situation | Behavior |
| --- | --- |
| Ordinary video, podcast or web music player | Reads the tab’s audio even if the website supplies no subtitle track. Only the selected tab is captured. |
| Fullscreen player | Uses the page overlay or a native video text track. Use the floating window if an embedded player covers the overlay. |
| Local file opened in Chrome | Enable **Allow access to file URLs** in the extension’s Chrome details. The **Computer audio** option also works with a desktop player when Chrome offers system audio. |
| Browser-internal pages, protected playback or an OS without a shareable audio track | Chrome or the player may block the overlay or supply silence. System-audio availability depends on the platform and selected surface. |
| Music | The speech recognizer can pick up intelligible vocals. Dense mixes, overlapping voices, accents and very short phrases can cause missing or inaccurate subtitles. Instrumental sections have no lyrics to translate. |
| Timing | The extension closes a phrase after a short pause or at about five seconds of continuous sound. Recognition and translation time come on top of that. If the computer falls behind, the desk reports skipped audio and returns to recent speech. |

## If something needs attention

| What you see | What to check |
| --- | --- |
| **Engine offline** | Run `Start-Captions.cmd`, wait for **Ready**, then use **Check connection**. Keep the two extracted folders in place. The first setup needs internet access to PyPI and Hugging Face. Re-run the launcher if a download was interrupted. |
| **No audio was shared** | Reopen the picker and select **Entire screen** with system audio enabled. For a website, **Chrome tab** captures its audio directly. |
| The sample works but the player stays quiet | Confirm the player is producing audible dialogue and that you clicked the toolbar icon on the intended tab. Try **Float captions** if the desk shows text but the website does not. |
| Windows reports a missing runtime DLL | Install Microsoft’s current x64 Visual C++ Redistributable, then reopen the engine. [Microsoft download](https://learn.microsoft.com/en-us/cpp/windows/latest-supported-vc-redist) |

## Implementation

The extension uses Manifest V3, Chrome tab capture, the Screen Capture API and Document Picture-in-Picture. A Web Audio worklet downmixes and resamples the captured signal to 16 kHz PCM for inference. Tab mode also routes the original audio to the speakers. Computer mode leaves playback to the original app.

The Python engine listens on `127.0.0.1:43175`. Silero voice activity detection gates multilingual Whisper Base. English output uses Whisper’s speech-to-English task. For other targets, M2M-100 translates recognized text, with an English intermediate when the detected source language has no M2M-100 language code. Same-language output uses the recognized speech directly. The menu exposes the model’s 100 target codes. Accuracy varies by language pair.

Speech and caption text stay in memory on your computer. The extension saves your target language. Python packages and pinned model snapshots are downloaded during setup. The Windows launcher keeps its environment and models in `%LOCALAPPDATA%\CaptionRelay`. A GPU, account, subscription and API key are unnecessary.

## Verification

The browser capture path, tab switching, subtitle overlay, floating window, and changes of target language were tested in Chromium with a test engine. Desktop stream handling was tested with generated audio. Live recognition accuracy, translation quality and the delay on your hardware still need an end-to-end check with the downloaded models. The **Test with English speech** control runs that check on your computer.

### References

- [Chrome tab capture](https://developer.chrome.com/docs/extensions/how-to/web-platform/screen-capture) and [screen-sharing controls](https://developer.chrome.com/docs/web-platform/screen-sharing-controls)
- [Chrome Document Picture-in-Picture](https://developer.chrome.com/docs/web-platform/document-picture-in-picture)
- [faster-whisper](https://github.com/SYSTRAN/faster-whisper) and [multilingual Whisper Base model](https://huggingface.co/Systran/faster-whisper-base)
- [Meta M2M-100 model and languages](https://huggingface.co/facebook/m2m100_418M) and [quantized CTranslate2 model](https://huggingface.co/mydubber-org/m2m100-418M-ct2-int8)
