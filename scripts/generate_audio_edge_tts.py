#!/usr/bin/env python3
"""Generate narration audio files using Microsoft Edge TTS.

Why:
- macOS `say` voice quality varies and MP3 encoding may be unavailable on some machines.
- Edge TTS provides much more natural Chinese voices and can directly output MP3.

Outputs (by default):
- assets/audio/*.mp3      (night begin + each role begins + night_end)
- assets/audio_end/*.mp3  (each role ends)
- assets/audio_avalon/*.mp3 (Avalon first-night begins)
- assets/audio_avalon_end/*.mp3 (Avalon first-night ends)
- assets/audio_secrethitler/*.mp3 (Secret Hitler first-night cues)

Notes:
- Generating requires internet access.
- Playback in-app is offline; files are bundled as static assets.
- "night.mp3" has 5s of trailing silence appended (iOS Safari workaround).
- macOS + Homebrew Python 常遇到 SSL 证书验证失败（Netskope 等企业代理或系统证书链问题），
  加 --insecure 跳过验证即可。

Requires edge-tts >= 7.2 (older releases compute a retired Sec-MS-GEC
token scheme and Microsoft rejects every synthesis handshake with 403).

Example:
  python3 scripts/generate_audio_edge_tts.py
  python3 scripts/generate_audio_edge_tts.py --game avalon
  python3 scripts/generate_audio_edge_tts.py --only night_end
  python3 scripts/generate_audio_edge_tts.py --dry-run
  python3 scripts/generate_audio_edge_tts.py --insecure --only treasure_master
"""

from __future__ import annotations

import argparse
import asyncio
import subprocess
import tempfile
from pathlib import Path

import edge_tts
import edge_tts.communicate as _edge_communicate
from edge_tts.constants import TRUSTED_CLIENT_TOKEN

# --- Edge TTS endpoint migration (stopgap; delete when obsolete) ---
# Microsoft retired the legacy read-aloud host (speech.platform.bing.com):
# the voices list still answers there, but the synthesis handshake rejects
# every client. edge-tts 7.3.1 (latest release at time of writing) still
# targets the retired host; the upstream migration (rany2/edge-tts#490)
# moves synthesis to api.msedgeservices.com with Chromium 155 client
# constants. Until a fixed edge-tts release ships, rebind the constants
# that edge_tts.communicate captured at import time. Delete this block once
# the installed edge-tts targets api.msedgeservices.com by itself.
# This shim requires edge-tts >= 7.3.1 for its v2 Sec-MS-GEC token generation.
_EDGE_CHROMIUM_FULL_VERSION = "155.0.4283.45"
_edge_communicate.WSS_URL = (
    "wss://api.msedgeservices.com/tts/cognitiveservices/websocket/v1"
    f"?Ocp-Apim-Subscription-Key={TRUSTED_CLIENT_TOKEN}"
)
_edge_communicate.SEC_MS_GEC_VERSION = f"2-{_EDGE_CHROMIUM_FULL_VERSION}"
_edge_communicate.WSS_HEADERS = {
    **_edge_communicate.WSS_HEADERS,
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
        f"(KHTML, like Gecko) Chrome/{_EDGE_CHROMIUM_FULL_VERSION} "
        f"Safari/537.36 Edg/{_EDGE_CHROMIUM_FULL_VERSION}"
    ),
}

ROOT_DIR = Path(__file__).resolve().parents[1]
OUT_BEGIN_DIR = ROOT_DIR / "assets" / "audio"
OUT_END_DIR = ROOT_DIR / "assets" / "audio_end"
OUT_BEGIN_DIR_AVALON = ROOT_DIR / "assets" / "audio_avalon"
OUT_END_DIR_AVALON = ROOT_DIR / "assets" / "audio_avalon_end"
OUT_BEGIN_DIR_SECRETHITLER = ROOT_DIR / "assets" / "audio_secrethitler"
OUT_END_DIR_SECRETHITLER = ROOT_DIR / "assets" / "audio_secrethitler_end"

# Canonical voice parameter set — the single source of truth for ALL game
# narration in this repo. Every batch (werewolf, avalon, future games) is
# generated with exactly these values so the narrator is the same person in
# every game. Never generate a batch with different voice/pitch/rate: the
# avalon assets shipped in Oct 2026 were synthesized with a different set
# and sounded like a different narrator; they were re-recorded under this
# set on 2026-10-14 (verified acoustically against the werewolf batch:
# median F0 112 Hz vs 114 Hz on "天黑请闭眼。").
DEFAULT_VOICE = "zh-CN-YunjianNeural"
DEFAULT_PITCH = "-20Hz"  # Lower pitch for deeper voice
DEFAULT_RATE = "-20%"    # Slower rate for more gravitas
DEFAULT_VOLUME = "+100%"  # Max TTS volume so role narration is clearly audible over BGM
DEFAULT_BOOST_DB = 10      # ffmpeg post-processing gain (dB) — edge-tts caps at +100%, this adds extra loudness

# Trailing silence duration in seconds for specific keys.
# "night" needs 5s silence so iOS Safari doesn't break the audio chain.
TRAILING_SILENCE: dict[str, int] = {
    "night": 5,
    "night_start": 5,
}

# Edge TTS does not expose pronunciation markup; use a phonetic homophone only
# in synthesized input while keeping the canonical role name in source text.
TTS_PRONUNCIATION_SUBSTITUTIONS: dict[str, str] = {
    "种狼": "肿狼",
    # 勒 is read lēi ("雷") by the TTS; 希特勒 is xī tè lè.
    "希特勒": "希特乐",
}

# Keep text single-source-of-truth here.
BEGIN_TEXT: dict[str, str] = {
    "night": "天黑请闭眼。",
    "night_end": "请各位整理表情。三、二、一，天亮了，请睁眼。",
    "wolf": "狼人请睁眼，互相确认身份后，请选择要袭击的玩家。",
    "wolf_queen": "狼美人请睁眼，请选择魅惑的对象。",
    "scarlet_wolf_king": "猩红狼王请睁眼，请选择附着猩红之子的玩家。",
    "dark_wolf_king": "狼王请睁眼，请确认开枪状态。",
    "nightmare": "噩梦之影请睁眼，请选择要恐惧的玩家。",
    "gargoyle": "石像鬼请睁眼，请选择要查验的玩家。",
    "awakened_gargoyle": "觉醒石像鬼，请睁眼，请选择要转化的玩家。",
    "wolf_robot": "机械狼人请睁眼，请选择要学习的玩家。",
    "guard": "守卫请睁眼，请选择要守护的玩家。",
    "witch": "女巫请睁眼，请选择要使用的药水。",
    "hunter": "猎人请睁眼，请确认开枪状态。",
    "seer": "预言家请睁眼，请选择要查验的玩家。",
    "mirror_seer": "预言家请睁眼，请选择要查验的玩家。",
    "seer_1": "1号预言家请睁眼，请选择要查验的玩家。",
    "seer_2": "2号预言家请睁眼，请选择要查验的玩家。",
    "magician": "魔术师请睁眼，请选择要交换的两名玩家。",
    "psychic": "通灵师请睁眼，请选择查验的玩家。",
    "slacker": "混血儿请睁眼，请选择你的榜样。",
    "wild_child": "野孩子请睁眼，请选择你的榜样。",
    "dreamcatcher": "摄梦人请睁眼，请选择摄梦对象。",
    "pure_white": "纯白之女请睁眼，请选择要查验的玩家。",
    "wolf_witch": "狼巫请睁眼，请选择要查验的玩家。",
    "silence_elder": "禁言长老请睁眼，请选择要禁言的玩家。",
    "voteban_elder": "禁票长老请睁眼，请选择要禁票的玩家。",
    "crow": "乌鸦请睁眼，请选择要诅咒的玩家。",
    "poisoner": "毒师请睁眼，请选择要毒杀的玩家。",
    "seed_wolf": "种狼请睁眼，请确认是否感染狼人袭击的目标。",
    "seed_wolf_infect_reveal": "所有玩家请睁眼，请看手机确认感染信息。",
    "treasure_master": "盗宝大师请睁眼，请查看底牌并选择一张作为你的身份。",
    "piper": "吹笛者请睁眼，请选择要催眠的玩家。",
    "shadow": "影子请睁眼，请选择你要模仿的玩家。",
    "avenger": "复仇者请睁眼，请查看你的阵营信息。",
    "thief": "盗贼请睁眼，请查看底牌并选择一张作为你的身份。",
    "cupid": "丘比特请睁眼，请选择两名玩家成为情侣。",
    "piper_hypnotized_reveal": "所有玩家请睁眼，请看手机确认信息。",
    "awakened_gargoyle_convert_reveal": "所有玩家请睁眼，请看手机确认转化信息。",
    "cupid_lovers_reveal": "所有玩家请睁眼，请看手机确认信息。",
    "eclipse_wolf_queen": "蚀时狼妃请睁眼，请选择要放逐的玩家。",    "hidden_wolf": "隐狼请睁眼，请查看你的狼同伴信息。",    "wolf_girl": "狼女孩请睁眼，请选择要表白的玩家。",

    "wolf_girl_confess_reveal": "所有玩家请睁眼，请看手机确认表白信息。",}

END_TEXT: dict[str, str] = {
    "wolf": "狼人请闭眼。",
    "wolf_queen": "狼美人请闭眼。",
    "scarlet_wolf_king": "猩红狼王请闭眼。",
    "dark_wolf_king": "狼王请闭眼。",
    "nightmare": "噩梦之影请闭眼。",
    "gargoyle": "石像鬼请闭眼。",
    "awakened_gargoyle": "觉醒石像鬼，请闭眼。",
    "wolf_robot": "机械狼人请闭眼。",
    "guard": "守卫请闭眼。",
    "witch": "女巫请闭眼。",
    "hunter": "猎人请闭眼。",
    "seer": "预言家请闭眼。",
    "mirror_seer": "预言家请闭眼。",
    "seer_1": "1号预言家请闭眼。",
    "seer_2": "2号预言家请闭眼。",
    "magician": "魔术师请闭眼。",
    "psychic": "通灵师请闭眼。",
    "slacker": "混血儿请闭眼。",
    "wild_child": "野孩子请闭眼。",
    "dreamcatcher": "摄梦人请闭眼。",
    "pure_white": "纯白之女请闭眼。",
    "wolf_witch": "狼巫请闭眼。",
    "silence_elder": "禁言长老请闭眼。",
    "voteban_elder": "禁票长老请闭眼。",
    "crow": "乌鸦请闭眼。",
    "poisoner": "毒师请闭眼。",
    "seed_wolf": "种狼请闭眼。",
    "seed_wolf_infect_reveal": "所有玩家请闭眼。",
    "treasure_master": "盗宝大师请闭眼。",
    "piper": "吹笛者请闭眼。",
    "shadow": "影子请闭眼。",
    "avenger": "复仇者请闭眼。",
    "thief": "盗贼请闭眼。",
    "cupid": "丘比特请闭眼。",
    "piper_hypnotized_reveal": "所有玩家请闭眼。",
    "awakened_gargoyle_convert_reveal": "所有玩家请闭眼。",
    "cupid_lovers_reveal": "所有玩家请闭眼。",
    "eclipse_wolf_queen": "蚀时狼妃请闭眼。",    "hidden_wolf": "隐狼请闭眼。",    "wolf_girl": "狼女孩请闭眼。",

    "wolf_girl_confess_reveal": "所有玩家请闭眼。",}


# 阿瓦隆第一晚播报（App 改编版，去手势；用户 2026-10-07 定稿）。
# 输出到 assets/audio_avalon/ 与 assets/audio_avalon_end/。
BEGIN_TEXT_AVALON: dict[str, str] = {
    "night": "天黑请闭眼。",
    # Full dawn narration (user-approved verbatim 2026-10-15): the short
    # "天亮了。" line was replaced by this text in commit 96163454 via a
    # lab regen that skipped the script's volume/boost chain, leaving the
    # clip ~13dB quieter than its siblings. The wording lives here now so
    # the clip is reproducible from the generator.
    "night_end": "请各位整理表情。三、二、一，天亮了，请睁眼。",
    "evil_reveal": "坏人请睁眼，请互相确认身份。",
    "evil_reveal_except_oberon": "除奥伯伦外，坏人请睁眼，请互相确认身份。",
    "merlin_reveal": "梅林请睁眼，请确认坏人身份。",
    "percival_reveal": "派西维尔请睁眼，请记住梅林和莫甘娜。",
}

END_TEXT_AVALON: dict[str, str] = {
    "evil_reveal": "坏人请闭眼。",
    "merlin_reveal": "梅林请闭眼。",
    "percival_reveal": "派西维尔请闭眼。",
}

BEGIN_TEXT_SECRETHITLER: dict[str, str] = {
    "night_start": "天黑请闭眼。",
    "evil_reveal_5_6": "法西斯和希特勒请睁眼，请在自己的设备上确认同伴身份和座位。确认后请点击确认信息。",
    "fascist_reveal_7_10": "法西斯请睁眼，请在自己的设备上确认同伴和希特勒的座位。确认后请点击确认信息。希特勒请保持闭眼。",
    "evil_close": "法西斯阵营玩家请闭眼。",
    "night_end": "请各位整理表情。三、二、一，天亮了，请睁眼。",
}

END_TEXT_SECRETHITLER: dict[str, str] = {}


def _apply_pronunciation_substitutions(text: str) -> str:
    synthesized_text = text
    for written_text, spoken_text in TTS_PRONUNCIATION_SUBSTITUTIONS.items():
        synthesized_text = synthesized_text.replace(written_text, spoken_text)
    return synthesized_text


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser()
    parser.add_argument("--voice", default=DEFAULT_VOICE, help=f"Edge TTS voice short name (default: {DEFAULT_VOICE})")
    parser.add_argument("--pitch", default=DEFAULT_PITCH, help=f"Pitch adjustment e.g. -20Hz (default: {DEFAULT_PITCH})")
    parser.add_argument("--rate", default=DEFAULT_RATE, help=f"Rate adjustment e.g. -20%% (default: {DEFAULT_RATE})")
    parser.add_argument("--volume", default=DEFAULT_VOLUME, help=f"Volume adjustment e.g. +50%% (default: {DEFAULT_VOLUME})")
    parser.add_argument("--boost", type=int, default=DEFAULT_BOOST_DB, help=f"ffmpeg volume boost in dB (default: {DEFAULT_BOOST_DB}). 0 to disable")
    parser.add_argument("--only", default="", help="Generate only one key (e.g. night_end)")
    parser.add_argument("--dry-run", action="store_true", help="Print what would be generated")
    parser.add_argument("--list-voices", action="store_true", help="Print available zh-CN male voices")
    parser.add_argument("--insecure", action="store_true", help="Skip SSL certificate verification (for corporate proxies like Netskope)")
    parser.add_argument(
        "--game",
        default="werewolf",
        choices=["werewolf", "avalon", "secrethitler"],
        help="Which game's narration to generate (default: werewolf)",
    )
    return parser.parse_args()


async def list_voices() -> None:
    voices = await edge_tts.list_voices()
    picks = [v for v in voices if v.get("Locale") == "zh-CN" and v.get("Gender") == "Male"]
    for v in picks:
        print(v.get("ShortName"))


async def generate_one(key: str, text: str, voice: str, pitch: str, rate: str, volume: str, out_path: Path, dry_run: bool, boost_db: int = 0) -> None:
    import os as _os
    proxy = _os.environ.get("https_proxy") or _os.environ.get("HTTPS_PROXY")
    if dry_run:
        silence = TRAILING_SILENCE.get(key, 0)
        parts = []
        if silence:
            parts.append(f"+{silence}s silence")
        if boost_db:
            parts.append(f"+{boost_db}dB boost")
        suffix = f" ({', '.join(parts)})" if parts else ""
        print(f"[dry-run] MP3{suffix}")
        return

    out_path.parent.mkdir(parents=True, exist_ok=True)

    silence_seconds = TRAILING_SILENCE.get(key, 0)
    needs_ffmpeg = silence_seconds > 0 or boost_db > 0
    synthesized_text = _apply_pronunciation_substitutions(text)

    if needs_ffmpeg:
        # Generate to temp file, then post-process with ffmpeg (boost + optional silence)
        with tempfile.NamedTemporaryFile(suffix=".mp3", delete=False) as tmp:
            tmp_path = Path(tmp.name)
        try:
            communicate = edge_tts.Communicate(synthesized_text, voice, pitch=pitch, rate=rate, volume=volume, proxy=proxy)
            await communicate.save(str(tmp_path))

            cmd: list[str] = ["ffmpeg", "-y", "-i", str(tmp_path)]

            if silence_seconds > 0:
                # Add silence source input
                cmd += ["-f", "lavfi", "-t", str(silence_seconds), "-i", "anullsrc=r=24000:cl=mono"]
                # Build filter: boost volume then concat with silence
                boost_filter = f"volume={boost_db}dB" if boost_db else ""
                if boost_filter:
                    cmd += ["-filter_complex", f"[0:a]{boost_filter}[boosted];[boosted][1:a]concat=n=2:v=0:a=1"]
                else:
                    cmd += ["-filter_complex", "[0:a][1:a]concat=n=2:v=0:a=1"]
            else:
                # Boost only, no silence
                cmd += ["-af", f"volume={boost_db}dB"]

            cmd += ["-b:a", "48k", str(out_path)]

            subprocess.run(cmd, check=True, capture_output=True)

            parts = []
            if silence_seconds:
                parts.append(f"+{silence_seconds}s silence")
            if boost_db:
                parts.append(f"+{boost_db}dB")
            print(f"Generated MP3 ({', '.join(parts)})")
        finally:
            tmp_path.unlink(missing_ok=True)
    else:
        communicate = edge_tts.Communicate(synthesized_text, voice, pitch=pitch, rate=rate, volume=volume, proxy=proxy)
        await communicate.save(str(out_path))
        print("Generated MP3")


async def main() -> None:
    args = parse_args()

    if args.insecure:
        import ssl as _ssl
        def _insecure_context(**kwargs):  # noqa: ANN003
            ctx = _ssl.SSLContext(_ssl.PROTOCOL_TLS_CLIENT)
            ctx.check_hostname = False
            ctx.verify_mode = _ssl.CERT_NONE
            return ctx
        _ssl.create_default_context = _insecure_context
        # edge-tts >= 7.3 prebuilds its SSL context from certifi at import
        # time, so patching create_default_context alone no longer takes
        # effect — rebind the prebuilt context as well.
        _edge_communicate._SSL_CTX = _insecure_context()
        print("WARNING: SSL certificate verification disabled (--insecure)")

    if args.list_voices:
        await list_voices()
        return

    only = args.only.strip()
    pitch = args.pitch
    rate = args.rate
    volume = args.volume
    boost = args.boost

    if boost:
        print(f"Post-processing: ffmpeg volume boost +{boost}dB")

    tasks = []

    if args.game == "avalon":
        begin_text, end_text = BEGIN_TEXT_AVALON, END_TEXT_AVALON
        begin_dir, end_dir = OUT_BEGIN_DIR_AVALON, OUT_END_DIR_AVALON
    elif args.game == "secrethitler":
        begin_text, end_text = BEGIN_TEXT_SECRETHITLER, END_TEXT_SECRETHITLER
        begin_dir, end_dir = OUT_BEGIN_DIR_SECRETHITLER, OUT_END_DIR_SECRETHITLER
    else:
        begin_text, end_text = BEGIN_TEXT, END_TEXT
        begin_dir, end_dir = OUT_BEGIN_DIR, OUT_END_DIR

    for key, text in begin_text.items():
        if only and only != key:
            continue
        tasks.append(generate_one(key, text, args.voice, pitch, rate, volume, begin_dir / f"{key}.mp3", args.dry_run, boost))

    for key, text in end_text.items():
        if only and only != key:
            continue
        tasks.append(generate_one(key, text, args.voice, pitch, rate, volume, end_dir / f"{key}.mp3", args.dry_run, boost))

    if not tasks:
        raise SystemExit(f"No tasks to run (only={only!r}).")

    # Run sequentially to avoid rate-limit spikes and to keep logs readable.
    for index, task in enumerate(tasks, start=1):
        print(f"[{index}/{len(tasks)}]", end=" ")
        await task

    if not args.dry_run:
        print(f"Done. Generated {len(tasks)} audio files.")


if __name__ == "__main__":
    asyncio.run(main())
