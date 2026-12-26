use chrono::Datelike;
use clap::{Parser, ValueEnum};
use std::fs;
use std::path::{Path, PathBuf};
use xwords::across::AcrossFileFormat;
use xwords::crossword::Crossword;
use xwords::fill::filler::{Filler, FillerConfig};
use xwords::json::JsonPuzzle;
use xwords::trie::Trie;

#[derive(Debug, Clone, Copy, PartialEq, Eq, ValueEnum)]
enum OutputFormat {
    Grid,
    Across,
    Json,
}

#[derive(Parser, Debug)]
#[command(name = "xwords", version, about = "Fast crossword grid generator for Rebusache")]
struct Cli {
    /// Input crossword template file (`.`/`:` = black cell, `X` = blank cell).
    #[arg(short = 'i', long = "input", required_unless_present = "build_trie")]
    input: Option<PathBuf>,

    /// Compile a .txt or .json wordlist into a .bincode trie and exit.
    #[arg(long = "build-trie", value_name = "WORDLIST_FILE")]
    build_trie: Option<PathBuf>,

    /// Wordlist name (e.g. `ro_dex_080`) or direct path to a `.bincode`/`.txt`/`.json` file.
    #[arg(short = 'w', long = "words", default_value = "ro_dex_080")]
    words: String,

    /// Optional directory to search for wordlists (or output directory for `--build-trie`).
    #[arg(long = "words-dir")]
    words_dir: Option<PathBuf>,

    /// Fold Romanian and foreign diacritics to ASCII A-Z (standard Romanian rebus style).
    #[arg(long = "fold-diacritics")]
    fold_diacritics: bool,

    /// Randomize word fill order.
    #[arg(short = 'r', long = "random")]
    random: bool,

    /// Deterministic RNG seed (implies `--random`).
    #[arg(short = 's', long = "seed")]
    seed: Option<u64>,

    /// Total maximum wall-clock time in seconds.
    #[arg(short = 'm', long = "max-time", default_value_t = 60)]
    max_time: u64,

    /// Per-attempt time budget in seconds before restarting with a new seed (0 disables restarts).
    #[arg(long = "attempt-time", default_value_t = 5)]
    attempt_time: u64,

    /// Output format (`grid`, `across`, or `json`).
    #[arg(short = 'f', long = "format", value_enum, default_value_t = OutputFormat::Grid)]
    format: OutputFormat,

    /// Puzzle title (for `across` and `json` outputs). Defaults to input file stem.
    #[arg(short = 't', long = "title")]
    title: Option<String>,

    /// Author name (for `across` and `json` outputs).
    #[arg(short = 'a', long = "author", default_value = "Rebusache")]
    author: String,

    /// Copyright text (for `across` and `json` outputs).
    #[arg(short = 'c', long = "copyright")]
    copyright: Option<String>,

    /// Write output to a file instead of stdout.
    #[arg(short = 'o', long = "output")]
    output: Option<PathBuf>,

    /// Print progress and solver stats to stderr.
    #[arg(short = 'l', long = "log")]
    log: bool,

    /// Enable flamegraph profiling (requires `--features profile`).
    #[cfg(feature = "profile")]
    #[arg(short = 'p', long = "profile")]
    profile: bool,
}

fn default_title_from_path(path: &Path) -> String {
    let stem = path
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("Crossword");
    stem.split(['_', '-', ' '])
        .filter(|part| !part.is_empty())
        .map(|part| {
            let mut chars = part.chars();
            match chars.next() {
                None => String::new(),
                Some(first) => first.to_uppercase().collect::<String>() + chars.as_str(),
            }
        })
        .collect::<Vec<_>>()
        .join(" ")
}

fn main() -> Result<(), String> {
    let cli = Cli::parse();

    if let Some(ref wordlist_file) = cli.build_trie {
        let out_path = Trie::build_bincode(
            wordlist_file,
            cli.words_dir.as_deref(),
            cli.fold_diacritics,
        )
        .map_err(|e| format!("Failed to build trie from {:?}: {}", wordlist_file, e))?;
        eprintln!("Built trie: {}", out_path.display());
        return Ok(());
    }

    #[cfg(feature = "profile")]
    if cli.profile {
        let guard = pprof::ProfilerGuard::new(100)
            .map_err(|e| format!("Failed to start profiler: {}", e))?;
        std::thread::spawn(move || loop {
            if let Ok(report) = guard.report().build() {
                if let Ok(file) = fs::File::create("flamegraph.svg") {
                    let _ = report.flamegraph(file);
                }
            }
            std::thread::sleep(std::time::Duration::from_secs(5));
        });
    }

    let input_path = cli
        .input
        .as_ref()
        .ok_or_else(|| "Missing --input file".to_string())?;

    let input = Crossword::parse_from_file(input_path)?;

    let trie_start = std::time::Instant::now();
    let trie = Trie::load_with_options(&cli.words, cli.words_dir.as_deref(), cli.fold_diacritics)
        .map_err(|e| format!("Failed to load wordlist '{}': {}", cli.words, e))?;

    if cli.log {
        eprintln!(
            "[INFO] Loaded wordlist '{}' ({} words, fold_diacritics={}) in {} ms",
            cli.words,
            trie.word_count(),
            cli.fold_diacritics,
            trie_start.elapsed().as_millis()
        );
    }

    let config = FillerConfig {
        random: cli.random || cli.seed.is_some(),
        seed: cli.seed,
        max_time_seconds: cli.max_time,
        attempt_time_seconds: cli.attempt_time,
        log: cli.log,
    };

    let outcome = Filler::new(&trie, config)
        .fill_with_stats(&input)
        .map_err(|s| format!("Failed to fill crossword: {}", s))?;

    let title = cli
        .title
        .unwrap_or_else(|| default_title_from_path(input_path));
    let copyright = cli
        .copyright
        .unwrap_or_else(|| format!("{} {}", chrono::Local::now().year(), cli.author));

    let rendered = match cli.format {
        OutputFormat::Grid => format!("{}", outcome.crossword),
        OutputFormat::Across => {
            let across = AcrossFileFormat::new(outcome.crossword, title, cli.author, copyright);
            format!("{}", across)
        }
        OutputFormat::Json => {
            let puzzle = JsonPuzzle::new(
                &outcome.crossword,
                title,
                cli.author,
                copyright,
                outcome.stats.seed_used,
                cli.words,
                cli.fold_diacritics,
            );
            puzzle.to_pretty_json()?
        }
    };

    if let Some(ref out_path) = cli.output {
        fs::write(out_path, format!("{}\n", rendered))
            .map_err(|e| format!("Failed to write output file {:?}: {}", out_path, e))?;
    } else {
        println!("{}", rendered);
    }

    Ok(())
}
