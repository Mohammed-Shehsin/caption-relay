"""Local, CPU-only speech recognition and translation."""
import os
from pathlib import Path

import ctranslate2
import numpy as np
import sentencepiece as spm
from faster_whisper import WhisperModel
from faster_whisper.vad import VadOptions, get_speech_timestamps
from huggingface_hub import snapshot_download
from huggingface_hub.errors import LocalEntryNotFoundError


def model_files(repo, revision, files):
    options = dict(repo_id=repo, revision=revision, allow_patterns=files)
    try:
        cached = Path(snapshot_download(**options, local_files_only=True))
        if all((cached / name).is_file() for name in files):
            return cached
    except LocalEntryNotFoundError:
        pass
    print(f"Downloading {repo}. Interrupted downloads can be resumed.", flush=True)
    return Path(snapshot_download(**options))


class CaptionModels:
    def __init__(self, languages):
        threads = max(1, min(6, (os.cpu_count() or 2) // 2))
        self.languages = languages
        speech = model_files(
            "Systran/faster-whisper-base", "ebe41f70d5b6dfa9166e2c581c45c9c0cfc57b66",
            ["config.json", "model.bin", "tokenizer.json", "vocabulary.txt"],
        )
        translation = model_files(
            "mydubber-org/m2m100-418M-ct2-int8", "71ff251591f41fa743595db5577a144460d77296",
            ["config.json", "model.bin", "shared_vocabulary.json", "sentencepiece.bpe.model"],
        )
        self.whisper = WhisperModel(str(speech), device="cpu", compute_type="int8",
                                    cpu_threads=threads, local_files_only=True)
        self.tokenizer = spm.SentencePieceProcessor(model_file=str(translation / "sentencepiece.bpe.model"))
        self.translator = ctranslate2.Translator(str(translation), device="cpu", compute_type="int8",
                                                intra_threads=threads)
        self.vad = VadOptions(threshold=0.40, min_speech_duration_ms=140,
                              min_silence_duration_ms=260, speech_pad_ms=160)

    def recognize(self, audio, task, language=None):
        segments, info = self.whisper.transcribe(
            audio, language=language, task=task, beam_size=1, best_of=1, temperature=0.0,
            condition_on_previous_text=False, without_timestamps=True, max_new_tokens=120,
        )
        text = "".join(segment.text for segment in segments).strip()
        return text, info.language

    def translate(self, text, source, target):
        prefix = f"__{target}__"
        pieces = [f"__{source}__", *self.tokenizer.encode(text, out_type=str), "</s>"]
        result = self.translator.translate_batch([pieces], target_prefix=[[prefix]],
                                                 beam_size=2, max_decoding_length=160)[0]
        output = result.hypotheses[0]
        if output and output[0] == prefix:
            output = output[1:]
        return self.tokenizer.decode(output).strip()

    def caption(self, pcm, target, language=None):
        audio = np.frombuffer(pcm, dtype="<i2").astype(np.float32) / 32768.0
        speech = get_speech_timestamps(audio, self.vad)
        if not speech:
            return {"text": "", "source": "", "target": target}
        audio = audio[speech[0]["start"]:speech[-1]["end"]]
        task = "translate" if target == "en" else "transcribe"
        text, detected = self.recognize(audio, task, language)
        source = {"jw": "jv", "nn": "no"}.get(detected, detected)
        if text and target != "en" and target != source:
            if source not in self.languages:
                # Whisper can also produce English for a language outside M2M-100.
                text, _ = self.recognize(audio, "translate", detected)
                source = "en"
            if text:
                text = self.translate(text, source, target)
        return {"text": text, "source": detected, "target": target}
