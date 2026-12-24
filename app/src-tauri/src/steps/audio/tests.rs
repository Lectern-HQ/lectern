use super::*;

#[test]
fn a_wavs_length_comes_from_its_size() {
    let dir = crate::testing::TempFolder::new("wav-seconds");
    let wav = dir.join("a.wav");
    std::fs::write(&wav, vec![0u8; 44 + 32_000 * 3]).unwrap();
    assert_eq!(wav_seconds(&wav), Some(3.0));
    assert_eq!(wav_seconds(&dir.join("none.wav")), None);
}

#[test]
fn progress_lines_give_seconds() {
    assert_eq!(parse_progress_seconds("out_time_us=80000000"), Some(80.0));
    assert_eq!(parse_progress_seconds("out_time_us=N/A"), None);
    assert_eq!(parse_progress_seconds("out_time_us=-1"), None);
    assert_eq!(parse_progress_seconds("progress=end"), None);
}

#[test]
fn the_duration_line_gives_the_length() {
    assert_eq!(
        parse_duration("  Duration: 01:44:59.76, start: 0.000000, bitrate: 36 kb/s"),
        Some(6299.76)
    );
    assert_eq!(parse_duration("  Duration: N/A, bitrate: N/A"), None);
    assert_eq!(
        parse_duration("    Duration: 00:00:01.00: x"),
        None,
        "a metadata tag named like the line, as ffmpeg prints tags"
    );
    assert_eq!(
        parse_duration("  Duration: 00:00:01.00:9, start: 0.000000"),
        None,
        "a time with extra parts"
    );
    assert_eq!(parse_duration(" Duration: 00:00:01.00, start: 0"), None);
    assert_eq!(parse_duration("Stream #0:0"), None);
}

#[test]
fn a_break_is_a_closed_silence_of_five_minutes_or_more() {
    let silence = |start, end| Silence { start, end };
    assert!(silence(100.0, Some(400.0)).is_break());
    assert!(!silence(100.0, Some(399.0)).is_break());
    assert!(!silence(100.0, None).is_break());
    assert_eq!(silence(2321.2, Some(3370.0)).minutes(), 17);
    assert_eq!(silence(1.0, None).minutes(), 0);
    assert_eq!(
        break_minutes(&[
            silence(0.0, Some(40.0)),
            silence(1000.0, Some(1600.0)),
            silence(3000.0, Some(3330.0)),
            silence(5000.0, None),
        ]),
        Some(16)
    );
    assert_eq!(break_minutes(&[silence(0.0, Some(40.0))]), None);
}

#[test]
fn silences_pair_starts_with_ends() {
    let stderr = "\
[Parsed_silencedetect_0 @ 0x1] silence_start: 0
[Parsed_silencedetect_0 @ 0x1] silence_end: 47.5 | silence_duration: 47.5
[Parsed_silencedetect_0 @ 0x1] silence_start: 2321.2
[Parsed_silencedetect_0 @ 0x1] silence_end: 3370.000062 | silence_duration: 1048.8
[Parsed_silencedetect_0 @ 0x1] silence_start: 6263";
    assert_eq!(
        parse_silences(stderr),
        [
            Silence {
                start: 0.0,
                end: Some(47.5)
            },
            Silence {
                start: 2321.2,
                end: Some(3370.000062)
            },
            Silence {
                start: 6263.0,
                end: None
            },
        ]
    );
    assert_eq!(parse_silences("silence_end: 5 | x"), []);
}

#[test]
fn arguments_make_16_khz_mono_and_use_the_pipeline_thresholds() {
    let args = wav_arguments(Path::new("/w/media.mp4"), Path::new("/w/audio.wav"), 1_000);
    let at = |flag: &str| args[args.iter().position(|a| a == flag).unwrap() + 1].clone();
    assert_eq!(at("-i"), "/w/media.mp4");
    assert_eq!(at("-ar"), "16000");
    assert_eq!(at("-ac"), "1");
    assert_eq!(args.last().unwrap(), "/w/audio.wav");
    assert_eq!(at("-fs"), "1000", "the WAV is capped");
    let silence = silence_arguments(Path::new("/w/audio.wav"));
    assert!(silence.contains(&"silencedetect=noise=-45dB:d=30".to_string()));
}

/// Bytes of one hour of the WAV: 16 kHz, 2 bytes a sample.
const HOUR_BYTES: u64 = 16_000 * 2 * 3600;

#[test]
fn a_wavs_size_follows_its_length() {
    assert_eq!(wav_bytes(0.0), 44);
    assert_eq!(wav_bytes(3600.0), 44 + HOUR_BYTES);
    assert_eq!(wav_bytes(-1.0), 44);
}

#[test]
fn a_recording_longer_than_the_longest_lecture_is_refused() {
    assert_eq!(MAX_LECTURE_HOURS, 6);
    let plenty = Some(u64::MAX);
    assert_eq!(check_length(Some(6.0 * 3600.0), plenty), Ok(()));
    assert_eq!(
        check_length(Some(6.0 * 3600.0 + 1.0), plenty),
        Err(AudioError::TooLong)
    );
    assert_eq!(
        check_length(Some(24.0 * 3600.0), None),
        Err(AudioError::TooLong),
        "even when the free space is not known"
    );
    assert_eq!(check_length(None, None), Ok(()), "no length stated");
}

#[test]
fn the_wav_must_fit_in_the_free_space_with_the_margin() {
    let needed = 44 + HOUR_BYTES + SPACE_MARGIN;
    assert_eq!(check_length(Some(3600.0), Some(needed)), Ok(()));
    assert_eq!(
        check_length(Some(3600.0), Some(needed - 1)),
        Err(AudioError::NotEnoughSpace(NotEnoughSpace {
            needed,
            free: needed - 1
        }))
    );
    assert_eq!(
        check_length(None, Some(SPACE_MARGIN)),
        Err(AudioError::NotEnoughSpace(NotEnoughSpace {
            needed: 44 + SPACE_MARGIN,
            free: SPACE_MARGIN
        })),
        "with no length stated, the margin must still be free"
    );
}

#[test]
fn the_wav_is_capped_at_the_longest_lecture_or_the_free_space() {
    let longest = 44 + 6 * HOUR_BYTES + 60 * HOUR_BYTES / 3600;
    assert_eq!(WavCap::for_free_space(None).bytes, longest);
    assert_eq!(WavCap::for_free_space(Some(u64::MAX)).bytes, longest);
    assert_eq!(
        WavCap::for_free_space(Some(SPACE_MARGIN + 5_000)).bytes,
        5_000
    );
    assert_eq!(WavCap::for_free_space(Some(1)).bytes, 0);
}

#[test]
fn a_recording_of_exactly_the_longest_length_fits_under_the_cap() {
    let six_hours = wav_bytes(6.0 * 3600.0);
    assert_eq!(check_length(Some(6.0 * 3600.0), None), Ok(()));
    assert_eq!(WavCap::for_free_space(None).check(six_hours), Ok(()));
    assert_eq!(
        WavCap::for_free_space(Some(u64::MAX)).check(six_hours + 1_000),
        Ok(()),
        "ffmpeg writes a little past the length it states"
    );
}

#[test]
fn a_wav_that_reached_its_cap_was_cut_short() {
    let by_length = WavCap::for_free_space(None);
    assert_eq!(by_length.check(by_length.bytes - 1), Ok(()));
    assert_eq!(by_length.check(by_length.bytes), Err(AudioError::TooLong));
    let by_space = WavCap::for_free_space(Some(SPACE_MARGIN + 5_000));
    assert_eq!(by_space.check(4_999), Ok(()));
    assert_eq!(
        by_space.check(5_100),
        Err(AudioError::Tool(ToolError::DiskFull)),
        "ffmpeg writes a little past the cap"
    );
}

#[test]
fn the_margin_is_counted_in_the_megabytes_the_messages_use() {
    let error = check_length(None, Some(0)).unwrap_err();
    assert_eq!(
        error.to_string(),
        "the audio needs 256 MB of free space and the disk has 0 MB"
    );
}

#[test]
fn every_audio_error_says_what_happened() {
    let words: Vec<String> = [
        AudioError::TooLong,
        AudioError::NotEnoughSpace(NotEnoughSpace {
            needed: 2_000_000,
            free: 1_000_000,
        }),
        AudioError::Tool(ToolError::DiskFull),
    ]
    .iter()
    .map(ToString::to_string)
    .collect();
    assert_eq!(
        words,
        [
            "the recording lasts longer than 6 hours",
            "the audio needs 2 MB of free space and the disk has 1 MB",
            "the disk is full"
        ]
    );
}

#[cfg(unix)]
mod with_a_fake_ffmpeg {
    use super::super::*;
    use crate::testing::{FakeTool, TempFolder};

    /// How the fake ffmpeg (a program named `tool`) stops with `reason`.
    fn stopped(reason: &str) -> AudioError {
        AudioError::Tool(ToolError::Stopped {
            tool: "tool".into(),
            reason: reason.into(),
        })
    }

    #[test]
    fn progress_uses_the_duration_from_the_error_output() {
        let fake = FakeTool::new(
            "ffmpeg-wav",
            "echo '  Duration: 00:01:20.00, start: 0' >&2\nsleep 0.2\necho out_time_us=40000000\necho progress=end",
        );
        let mut seen = Vec::new();
        let wav = make_wav(
            fake.program(),
            Path::new("/w/media.mp4"),
            &Cancel::default(),
            |p| seen.push(p),
        )
        .unwrap();
        assert_eq!(wav, PathBuf::from("/w/audio.wav"));
        assert_eq!(
            seen,
            [Progress {
                done_seconds: 40.0,
                total_seconds: Some(80.0)
            }]
        );
    }

    #[test]
    fn a_failing_conversion_reports_ffmpegs_last_line() {
        let fake = FakeTool::new("ffmpeg-bad", "echo 'Invalid data found' >&2\nexit 1");
        let err = make_wav(
            fake.program(),
            Path::new("/w/m.mp4"),
            &Cancel::default(),
            |_| {},
        )
        .unwrap_err();
        assert_eq!(err, stopped("Invalid data found"));
        let err =
            find_silences(fake.program(), Path::new("/w/a.wav"), &Cancel::default()).unwrap_err();
        assert_eq!(AudioError::Tool(err), stopped("Invalid data found"));
    }

    #[test]
    fn a_full_disk_is_recognised_above_ffmpegs_last_line() {
        let fake = FakeTool::new(
            "ffmpeg-full",
            "echo 'Error writing trailer: No space left on device' >&2\necho 'Conversion failed!' >&2\nexit 1",
        );
        let err = make_wav(
            fake.program(),
            Path::new("/w/m.mp4"),
            &Cancel::default(),
            |_| {},
        )
        .unwrap_err();
        assert_eq!(err, AudioError::Tool(ToolError::DiskFull));
    }

    /// A tiny file that says it lasts a day is refused before any WAV is written: the
    /// fake ffmpeg leaves a mark when asked to convert (`-fs` is only in that run).
    #[test]
    fn a_recording_that_says_it_is_too_long_is_never_converted() {
        let dir = TempFolder::new("ffmpeg-too-long");
        let mark = dir.join("converted");
        let fake = FakeTool::new(
            "ffmpeg-too-long",
            &format!(
                "echo '  Duration: 24:00:00.00, start: 0' >&2\ncase \"$*\" in *-fs*) touch '{}';; esac",
                mark.display()
            ),
        );
        let err = make_wav(
            fake.program(),
            &dir.join("media.mp4"),
            &Cancel::default(),
            |_| {},
        )
        .unwrap_err();
        assert_eq!(err, AudioError::TooLong);
        assert!(!mark.exists(), "the conversion did not run");
    }

    /// Refuses the 24-hour recording a fake ffmpeg describes with `stderr` first.
    fn refuses_after(name: &str, stderr: &str) {
        let dir = TempFolder::new(name);
        let fake = FakeTool::new(
            name,
            &format!(
                "{stderr}\necho '  Duration: 24:00:00.00, start: 0.000000, bitrate: 1 kb/s' >&2"
            ),
        );
        let err = make_wav(
            fake.program(),
            &dir.join("media.mp4"),
            &Cancel::default(),
            |_| {},
        )
        .unwrap_err();
        assert_eq!(err, AudioError::TooLong, "{name}");
    }

    /// A tag the site chose, printed before the real line, cannot set the length.
    #[test]
    fn a_tag_named_like_the_duration_line_is_not_the_length() {
        refuses_after("ffmpeg-forged", "echo '    Duration: 00:00:01.00: x' >&2");
    }

    /// A tag that is not UTF-8 (Latin-1 is common) does not hide the lines after it.
    #[test]
    fn a_line_that_is_not_utf8_does_not_hide_the_length() {
        refuses_after("ffmpeg-latin1", "printf '    title : Caf\\351\\n' >&2");
    }

    /// A file that says it is short but decodes to more than the cap: ffmpeg stops at
    /// `-fs` and ends without an error, so the size tells it was cut.
    #[test]
    fn a_wav_cut_at_the_cap_is_not_transcribed() {
        let dir = TempFolder::new("ffmpeg-cut");
        let cap = WavCap::for_free_space(Some(SPACE_MARGIN + 5_000));
        let fake = FakeTool::new(
            "ffmpeg-cut",
            &format!(
                "head -c 5100 /dev/zero > '{}'",
                dir.join("audio.wav").display()
            ),
        );
        let media = dir.join("media.mp4");
        let err = convert(fake.program(), &media, cap, &Cancel::default(), |_| {}).unwrap_err();
        assert_eq!(err, AudioError::Tool(ToolError::DiskFull));
        let short = FakeTool::new(
            "ffmpeg-short",
            &format!(
                "head -c 4000 /dev/zero > '{}'",
                dir.join("audio.wav").display()
            ),
        );
        assert_eq!(
            convert(short.program(), &media, cap, &Cancel::default(), |_| {}),
            Ok(dir.join("audio.wav"))
        );
    }

    #[test]
    fn silences_are_read_from_the_error_output() {
        let fake = FakeTool::new(
            "ffmpeg-silence",
            "echo '[s @ 0x1] silence_start: 20' >&2\necho '[s @ 0x1] silence_end: 60 | silence_duration: 40' >&2",
        );
        let silences =
            find_silences(fake.program(), Path::new("/w/a.wav"), &Cancel::default()).unwrap();
        assert_eq!(
            silences,
            [Silence {
                start: 20.0,
                end: Some(60.0)
            }]
        );
    }

    /// The real ffmpeg on 20 s of tone, 40 s of silence, 20 s of tone.
    /// Needs ffmpeg installed: `cargo test -- --ignored`.
    #[test]
    #[ignore = "needs ffmpeg installed"]
    fn real_ffmpeg_makes_the_wav_and_finds_the_silence() {
        let dir = TempFolder::new("real-ffmpeg");
        let media = dir.join("media.m4a");
        let made = std::process::Command::new("ffmpeg")
            .args([
                "-loglevel",
                "error",
                "-f",
                "lavfi",
                "-i",
                "sine=duration=20",
            ])
            .args(["-f", "lavfi", "-i", "anullsrc=r=44100:cl=mono:d=40"])
            .args(["-f", "lavfi", "-i", "sine=duration=20"])
            .args(["-filter_complex", "[0][1][2]concat=n=3:v=0:a=1"])
            .arg(&media)
            .status()
            .unwrap();
        assert!(made.success());
        let ffmpeg = crate::system::tools::locate(crate::system::tools::Tool::FFMPEG).unwrap();
        let ffmpeg = Program {
            path: &ffmpeg,
            work_dir: &dir,
        };
        let mut seen = Vec::new();
        let wav = make_wav(ffmpeg, &media, &Cancel::default(), |p| seen.push(p)).unwrap();
        assert!(wav.is_file());
        let last = seen.last().unwrap();
        assert_eq!(last.total_seconds, Some(80.0));
        assert!(last.done_seconds > 79.0);

        let silences = find_silences(ffmpeg, &wav, &Cancel::default()).unwrap();
        assert_eq!(silences.len(), 1);
        assert!((silences[0].start - 20.0).abs() < 0.5);
        assert!((silences[0].end.unwrap() - 60.0).abs() < 0.5);
    }
}
