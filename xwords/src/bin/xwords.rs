use chrono::Datelike;
use clap::{Parser, ValueEnum};
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};
use xwords::across::AcrossFileFormat;
use xwords::crossword::Crossword;
use xwords::fill::filler::{Filler, FillerConfig};
use xwords::json::JsonPuzzle;
use xwords::template::{
    analyze_template, generate_template, parse_dimensions, Symmetry, TemplateConfig,
};
use xwords::trie::Trie;

#[derive(Debug, Clone, Copy, PartialEq, Eq, ValueEnum)]
enum OutputFormat {
    Grid,
    Across,
    Json,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, ValueEnum)]
enum SymmetryArg {
    Rotational,
    Mirror,
    None,
}

impl From<SymmetryArg> for Symmetry {
    fn from(value: SymmetryArg) -> Self {
        match value {
            SymmetryArg::Rotational => Symmetry::Rotational,
            SymmetryArg::Mirror => Symmetry::Mirror,
            SymmetryArg::None => Symmetry::None,
        }
    }
}

#[derive(Parser, Debug)]
#[command(name = "xwords", version, about = "Fast crossword grid generator for Rebusache")]
struct Cli {
    /// Input crossword template file (`.`/`:` = black cell, `X` = blank cell).
    #[arg(short = 'i', long = "input", conflicts_with = "generate")]
    input: Option<PathBuf>,

    /// Procedurally generate a random crossword template of size WxH (e.g. `5x5`, `8x8`, `11x11`).
    #[arg(short = 'g', long = "generate", value_name = "WxH", conflicts_with = "input")]
    generate: Option<String>,

    /// Output only the procedurally generated template (requires `--generate`).
    #[arg(long = "template-only", requires = "generate")]
    template_only: bool,

    /// Symmetry mode for `--generate`.
    #[arg(long = "symmetry", value_enum, default_value_t = SymmetryArg::Rotational)]
    symmetry: SymmetryArg,

    /// Target black-square ratio (0.0 to 0.5) for `--generate`.
    #[arg(long = "block-ratio")]
    block_ratio: Option<f64>,

    /// Minimum word length for `--generate` (default: 3).
    #[arg(long = "min-word-len")]
    min_word_len: Option<usize>,

    /// Maximum word length cap for `--generate`.
    #[arg(long = "max-word-len")]
    max_word_len: Option<usize>,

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

fn build_template_config(cli: &Cli, raw_dims: &str) -> Result<TemplateConfig, String> {
    let (width, height) = parse_dimensions(raw_dims)?;
    let mut cfg = TemplateConfig::for_size(width, height)?;
    cfg.symmetry = cli.symmetry.into();
    if let Some(ratio) = cli.block_ratio {
        cfg.target_block_ratio = ratio;
    }
    if let Some(min_len) = cli.min_word_len {
        cfg.min_word_len = min_len;
    }
    if let Some(max_len) = cli.max_word_len {
        cfg.max_word_len = Some(max_len);
    }
    Ok(cfg)
}

fn derive_sub_seed(base: u64, stream: u64) -> u64 {
    let mut z = base
        .wrapping_add(stream.wrapping_mul(0x9E37_79B9_7F4A_7C15))
        .wrapping_add(0xBF58_476D_1CE4_E5B9);
    z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
    z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
    z ^ (z >> 31)
}

fn write_output(output: Option<&PathBuf>, rendered: &str) -> Result<(), String> {
    if let Some(out_path) = output {
        fs::write(out_path, format!("{}\n", rendered))
            .map_err(|e| format!("Failed to write output file {:?}: {}", out_path, e))?;
    } else {
        println!("{}", rendered);
    }
    Ok(())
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

    if cli.input.is_none() && cli.generate.is_none() {
        return Err("Provide either --input <FILE> or --generate <WxH>".to_string());
    }

    // Handle `--generate WxH --template-only` without loading a wordlist
    if let Some(ref raw_dims) = cli.generate {
        if cli.template_only {
            let template_cfg = build_template_config(&cli, raw_dims)?;
            let root_seed = cli.seed.unwrap_or_else(rand::random);
            let template = generate_template(&template_cfg, root_seed)?;
            if cli.log {
                let stats = analyze_template(&template);
                eprintln!(
                    "[INFO] Generated {}x{} template (seed={}, blocks={}, letters={}, words={}, len={}..={}, open_sq={})",
                    stats.width,
                    stats.height,
                    root_seed,
                    stats.black_cells,
                    stats.white_cells,
                    stats.word_count,
                    stats.min_word_len,
                    stats.max_word_len,
                    stats.max_open_square
                );
            }
            let rendered = format!("{}", template);
            return write_output(cli.output.as_ref(), &rendered);
        }
    }

    let trie_start = Instant::now();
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

    let (filled_crossword, seed_used, default_title) = if let Some(ref raw_dims) = cli.generate {
        let template_cfg = build_template_config(&cli, raw_dims)?;
        let root_seed = cli.seed.unwrap_or_else(rand::random);
        let total_deadline = Instant::now() + Duration::from_secs(cli.max_time);
        let per_template_secs = if cli.attempt_time > 0 {
            cli.attempt_time
        } else {
            cli.max_time
        };

        let mut template_attempt: u64 = 0;
        let solved = loop {
            let now = Instant::now();
            if now >= total_deadline {
                return Err(format!(
                    "Failed to generate and fill {}x{} crossword within {}s ({} templates tried)",
                    template_cfg.width, template_cfg.height, cli.max_time, template_attempt
                ));
            }
            let remaining_secs = total_deadline.saturating_duration_since(now).as_secs().max(1);
            let budget_secs = remaining_secs.min(per_template_secs.max(1));

            let template_seed = if template_attempt == 0 {
                root_seed
            } else {
                derive_sub_seed(root_seed, template_attempt)
            };
            let fill_seed = derive_sub_seed(root_seed ^ 0xA5A5_5A5A_1234_5678, template_attempt);

            let template = generate_template(&template_cfg, template_seed)?;
            if cli.log {
                let stats = analyze_template(&template);
                eprintln!(
                    "[INFO] Template #{} ({}x{}, seed={}, blocks={}, letters={}, words={}, len={}..={}, open_sq={})",
                    template_attempt + 1,
                    stats.width,
                    stats.height,
                    template_seed,
                    stats.black_cells,
                    stats.white_cells,
                    stats.word_count,
                    stats.min_word_len,
                    stats.max_word_len,
                    stats.max_open_square
                );
            }

            let config = FillerConfig {
                random: true,
                seed: Some(fill_seed),
                max_time_seconds: budget_secs,
                attempt_time_seconds: budget_secs,
                log: cli.log,
            };

            match Filler::new(&trie, config).fill_with_stats(&template) {
                Ok(outcome) => break outcome.crossword,
                Err(err) => {
                    if cli.log {
                        eprintln!(
                            "[INFO] Template #{} did not fill ({}); trying a fresh template...",
                            template_attempt + 1,
                            err
                        );
                    }
                    template_attempt += 1;
                }
            }
        };

        let title = format!("Crossword {}x{}", template_cfg.width, template_cfg.height);
        (solved, Some(root_seed), title)
    } else {
        let input_path = cli
            .input
            .as_ref()
            .ok_or_else(|| "Missing --input file".to_string())?;
        let input = Crossword::parse_from_file(input_path)?;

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

        (
            outcome.crossword,
            outcome.stats.seed_used,
            default_title_from_path(input_path),
        )
    };

    let title = cli.title.unwrap_or(default_title);
    let copyright = cli
        .copyright
        .unwrap_or_else(|| format!("{} {}", chrono::Local::now().year(), cli.author));

    let rendered = match cli.format {
        OutputFormat::Grid => format!("{}", filled_crossword),
        OutputFormat::Across => {
            let across = AcrossFileFormat::new(filled_crossword, title, cli.author, copyright);
            format!("{}", across)
        }
        OutputFormat::Json => {
            let puzzle = JsonPuzzle::new(
                &filled_crossword,
                title,
                cli.author,
                copyright,
                seed_used,
                cli.words,
                cli.fold_diacritics,
            );
            puzzle.to_pretty_json()?
        }
    };

    write_output(cli.output.as_ref(), &rendered)
}
