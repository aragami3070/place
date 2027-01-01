#!/usr/bin/env python3
"""Преобразует историю перекрашивания пикселей в MP4 без звука."""

import argparse
import json
import math
import re
import subprocess
from datetime import datetime, timezone
from pathlib import Path


def load_events(source, size):
    with source.open(encoding='utf-8') as file:
        records = json.load(file)
    if not isinstance(records, list) or not records:
        raise ValueError('ожидается непустой массив событий')

    events = []
    for index, record in enumerate(records, 1):
        try:
            x, y, colour, date = (record[key] for key in ('x', 'y', 'colour', 'date'))
            if any(type(n) is not int or not 0 <= n < size for n in (x, y)):
                raise ValueError(f'координаты должны быть целыми числами от 0 до {size - 1}')
            if not isinstance(colour, str) or not re.fullmatch(r'[0-9a-fA-F]{6}', colour):
                raise ValueError('colour должен содержать шесть шестнадцатеричных цифр без #')
            timestamp = datetime.fromisoformat(date.replace('Z', '+00:00'))
            if timestamp.utcoffset() is None:
                raise ValueError('date должен содержать часовой пояс')
            events.append((timestamp.astimezone(timezone.utc), (y * size + x) * 3, bytes.fromhex(colour)))
        except (AttributeError, KeyError, TypeError, ValueError) as error:
            raise ValueError(f'событие №{index}: {error}') from error
    return sorted(events, key=lambda event: event[0])


def render(events, args):
    clock = [0.0]
    for previous, current in zip(events, events[1:]):
        gap = (current[0] - previous[0]).total_seconds()
        clock.append(clock[-1] + min(gap, args.max_gap))
    replay_frames = round(args.duration * args.fps)
    total_frames = replay_frames + round(args.hold * args.fps)
    frames = [round(t / clock[-1] * (replay_frames - 1)) if clock[-1] else 0 for t in clock]

    canvas = bytearray(b'\xff' * (args.size * args.size * 3))
    output_size = args.size * args.scale
    command = [
        'ffmpeg', '-hide_banner', '-loglevel', 'error', '-n',
        '-f', 'rawvideo', '-pixel_format', 'rgb24', '-video_size', f'{args.size}x{args.size}',
        '-framerate', str(args.fps), '-i', 'pipe:0',
        '-vf', f'scale={output_size}:{output_size}:flags=neighbor', '-an',
        '-c:v', 'libx264', '-crf', '16', '-pix_fmt', 'yuv420p',
        '-movflags', '+faststart', str(args.output.resolve()),
    ]
    with subprocess.Popen(command, stdin=subprocess.PIPE) as ffmpeg:
        try:
            with ffmpeg.stdin as pipe:
                index = 0
                for frame in range(total_frames):
                    while index < len(events) and frames[index] <= frame:
                        _, offset, colour = events[index]
                        canvas[offset:offset + 3] = colour
                        index += 1
                    pipe.write(canvas)
        except BrokenPipeError as error:
            raise ValueError('FFmpeg прекратил запись; подробности выше') from error
        if ffmpeg.wait():
            raise ValueError('FFmpeg не смог записать видео; подробности выше')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('input', type=Path, help='файл JSON с историей')
    parser.add_argument('output', type=Path, nargs='?', help='выходной MP4 (по умолчанию: <имя>-timelapse.mp4 рядом с JSON)')
    parser.add_argument('--size', type=int, default=256, help='сторона холста (по умолчанию 256)')
    parser.add_argument('--scale', type=int, default=4, help='коэффициент увеличения (по умолчанию 4)')
    parser.add_argument('--fps', type=int, default=30, help='кадров в секунду (по умолчанию 30)')
    parser.add_argument('--duration', type=float, default=28, help='секунд на историю (по умолчанию 28)')
    parser.add_argument('--hold', type=float, default=2, help='секунд на финальный кадр (по умолчанию 2)')
    parser.add_argument('--max-gap', type=float, default=2, help='предел паузы между событиями в исходном времени до сжатия (по умолчанию 2 с)')
    args = parser.parse_args()
    if min(args.size, args.scale, args.fps) < 1 or args.size * args.scale % 2:
        parser.error('size, scale и fps должны быть положительными, итоговый размер — чётным')
    if not all(math.isfinite(n) for n in (args.duration, args.hold, args.max_gap)):
        parser.error('duration, hold и max-gap должны быть конечными числами')
    if round(args.duration * args.fps) < 1 or args.hold < 0 or args.max_gap <= 0:
        parser.error('duration должен давать хотя бы один кадр, hold ≥ 0, max-gap > 0')
    if args.output is None:
        args.output = args.input.with_name(f'{args.input.stem}-timelapse.mp4')
    if args.output.suffix.lower() != '.mp4':
        parser.error('имя выходного файла должно оканчиваться на .mp4')
    if args.output.exists():
        parser.error(f'{args.output} уже существует; укажите другое имя')
    try:
        events = load_events(args.input, args.size)
        render(events, args)
    except (OSError, ValueError) as error:
        parser.exit(1, f'Ошибка: {error}\n')
    print(f'Готово: {args.output} ({len(events)} событий)')


if __name__ == '__main__':
    main()
