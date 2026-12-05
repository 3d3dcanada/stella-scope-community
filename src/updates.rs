//! A new version, and what is new in this one.
//!
//! The person is asked once, in a pop-up, whether Stella Scope may look for a new version once a day; the choice in the pop-up is yes
//! (the owner 2026-11-30: anything automatic is on by default, and the way to turn it off is in the pop-up that asks). A look is one GET of
//! the newest release of the public repository from GitHub's public API: no printer data, no identifier, no version number (the
//! User-Agent is the bare name, which GitHub requires). At most once a day, with a 10 s limit; a failure logs one line, shows nothing
//! and is tried again the next day. Nothing is ever downloaded or installed. A refused choice makes no request at all.
//! After an update the notes of the new version (built in from `docs/RELEASE-NOTES-<version>.txt`) are shown once.
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::Duration;

const RELEASES: &str =
    "https://api.github.com/repos/3d3dcanada/stella-scope-community/releases/latest";
pub const RELEASES_PAGE: &str = "https://github.com/3d3dcanada/stella-scope-community/releases";
pub const VERSION: &str = env!("CARGO_PKG_VERSION");
/// The notes of this version. A version with no notes file does not build, so a release cannot ship without them.
const NOTES: &str = include_str!(concat!(
    "../docs/RELEASE-NOTES-",
    env!("CARGO_PKG_VERSION"),
    ".txt"
));
const DAY: f64 = 86_400.0;

/// The release list. Tests and the test build point it at a local fake with `STELLA_RELEASES_URL`; a shipped build ignores it.
fn url() -> String {
    #[cfg(any(test, feature = "test-machine-lock"))]
    if let Ok(u) = std::env::var("STELLA_RELEASES_URL") {
        return u;
    }
    RELEASES.to_owned()
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct State {
    /// The person's answer; `None` until the pop-up has been answered.
    #[serde(default)]
    pub check: Option<bool>,
    /// The version whose notes were shown.
    #[serde(default)]
    pub seen: Option<String>,
    /// When the last look was made (seconds), answered or not.
    #[serde(default)]
    pub last_try: f64,
    /// The newest release the last answered look found.
    #[serde(default)]
    pub latest: Option<Release>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Release {
    pub version: String,
    pub url: String,
}

/// `a` is a later version than `b` ("0.6.10" after "0.6.9"; a leading v is ignored).
pub fn newer(a: &str, b: &str) -> bool {
    let n = |v: &str| -> Vec<u64> {
        v.trim()
            .trim_start_matches('v')
            .split('.')
            .map(|p| {
                p.chars()
                    .take_while(char::is_ascii_digit)
                    .collect::<String>()
                    .parse()
                    .unwrap_or(0)
            })
            .collect()
    };
    let (a, b) = (n(a), n(b));
    (0..a.len().max(b.len()))
        .map(|i| {
            (
                a.get(i).copied().unwrap_or(0),
                b.get(i).copied().unwrap_or(0),
            )
        })
        .find(|(x, y)| x != y)
        .is_some_and(|(x, y)| x > y)
}

/// The "What is new" part of the release notes: the lines under that heading, up to the next heading.
pub fn whats_new(notes: &str) -> String {
    let lines: Vec<&str> = notes.lines().collect();
    let Some(start) = lines.iter().position(|l| l.trim() == "What is new") else {
        return String::new();
    };
    let mut out = Vec::new();
    let mut i = start + 1;
    if lines.get(i).is_some_and(|l| l.starts_with("---")) {
        i += 1;
    }
    while i < lines.len() {
        if lines.get(i + 1).is_some_and(|n| n.starts_with("---")) {
            break;
        }
        out.push(lines[i]);
        i += 1;
    }
    out.join("\n").trim().to_owned()
}

/// One look at the release list. The reply must be GitHub's shape: a plain version tag and a github.com address.
pub fn fetch(url: &str) -> Result<Release, String> {
    let agent: ureq::Agent = ureq::Agent::config_builder()
        .timeout_global(Some(Duration::from_secs(10)))
        .http_status_as_error(false)
        .build()
        .into();
    let mut r = agent
        .get(url)
        .header("User-Agent", "StellaScope")
        .header("Accept", "application/vnd.github+json")
        .call()
        .map_err(|e| format!("GitHub could not be reached ({e})"))?;
    let status = r.status().as_u16();
    if status != 200 {
        return Err(format!("GitHub answered HTTP {status}"));
    }
    let v: Value = serde_json::from_str(&r.body_mut().read_to_string().unwrap_or_default())
        .map_err(|_| "GitHub's answer was not a release".to_owned())?;
    let version = v["tag_name"]
        .as_str()
        .unwrap_or("")
        .trim_start_matches('v')
        .to_owned();
    let page = v["html_url"].as_str().unwrap_or("");
    if version.is_empty()
        || version.len() > 20
        || !version.chars().all(|c| c.is_ascii_digit() || c == '.')
        || !page.starts_with("https://github.com/3d3dcanada/")
    {
        return Err("GitHub's answer was not a release".into());
    }
    Ok(Release {
        version,
        url: page.to_owned(),
    })
}

pub struct Updates {
    file: PathBuf,
    write: bool,
    st: Mutex<State>,
}

static UPDATES: OnceLock<Arc<Updates>> = OnceLock::new();

/// The service's one copy, kept in `updates.json` beside the settings. A replay writes nothing and never looks.
pub fn init(dir: &Path, write: bool) -> Arc<Updates> {
    UPDATES
        .get_or_init(|| Arc::new(Updates::open(dir, write)))
        .clone()
}

pub fn get() -> Option<Arc<Updates>> {
    UPDATES.get().cloned()
}

impl Updates {
    pub fn open(dir: &Path, write: bool) -> Self {
        let file = dir.join("updates.json");
        let st = std::fs::read_to_string(&file)
            .ok()
            .and_then(|t| serde_json::from_str(&t).ok())
            .unwrap_or_default();
        Updates {
            file,
            write,
            st: Mutex::new(st),
        }
    }

    pub fn state(&self) -> State {
        self.st.lock().unwrap_or_else(|e| e.into_inner()).clone()
    }

    fn put(&self, s: State) {
        if self.write {
            if let Err(e) = std::fs::write(
                &self.file,
                serde_json::to_string_pretty(&s).unwrap_or_default(),
            ) {
                eprintln!(
                    "the new-version choice could not be kept in {}: {e}",
                    self.file.display()
                );
            }
        }
        *self.st.lock().unwrap_or_else(|e| e.into_inner()) = s;
    }

    /// The person's answer and, when the notes of this version were shown, that they were.
    pub fn set(&self, check: Option<bool>, seen: bool) -> State {
        let mut s = self.state();
        if check.is_some() {
            s.check = check;
        }
        if seen {
            s.seen = Some(VERSION.to_owned());
        }
        self.put(s.clone());
        s
    }

    /// What the page shows: the choice, a newer version if one was found, and this version's notes until they were seen.
    pub fn view(&self) -> Value {
        let s = self.state();
        let newer_one = s.latest.as_ref().filter(|r| newer(&r.version, VERSION));
        json!({
            "version": VERSION,
            "asked": s.check.is_some(),
            "check": s.check.unwrap_or(true),
            "newer": newer_one,
            "whats_new": (s.seen.as_deref() != Some(VERSION)).then(|| whats_new(NOTES)),
            "releases": RELEASES_PAGE,
        })
    }

    /// The daily look: nothing at all unless the person said yes and a day has passed since the last look. True when a request was made.
    pub fn tick(&self, now: f64) -> bool {
        let s = self.state();
        if s.check != Some(true) || !self.write || now - s.last_try < DAY {
            return false;
        }
        let _ = self.look(now);
        true
    }

    /// One look now (the daily one, or Help's "Look for a new version now"). A failure keeps what was known and logs one line.
    pub fn look(&self, now: f64) -> Result<Option<Release>, String> {
        let got = fetch(&url());
        let mut s = self.state();
        s.last_try = now;
        let out = match got {
            Ok(r) => {
                s.latest = Some(r.clone());
                Ok(newer(&r.version, VERSION).then_some(r))
            }
            Err(e) => {
                eprintln!("new-version check: {e}; trying again tomorrow");
                Err(e)
            }
        };
        self.put(s);
        out
    }

    /// The service's daily look, in its own thread.
    pub fn spawn(self: Arc<Self>) {
        let _ = std::thread::Builder::new()
            .name("new-version".into())
            .spawn(move || loop {
                self.tick(crate::model::now());
                // a cheap check of the choice and the date; the look itself is once a day. A minute, so a yes just given is acted on soon.
                std::thread::sleep(Duration::from_secs(60));
            });
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{Read, Write};
    use std::net::TcpListener;
    use std::sync::atomic::{AtomicUsize, Ordering};

    /// A fake release list: answers every request with `reply` and counts the requests it was sent.
    fn fake(reply: &'static str) -> (String, Arc<AtomicUsize>) {
        let server = TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = server.local_addr().unwrap();
        let n = Arc::new(AtomicUsize::new(0));
        let seen = n.clone();
        std::thread::spawn(move || {
            for s in server.incoming() {
                let Ok(mut s) = s else { continue };
                seen.fetch_add(1, Ordering::SeqCst);
                let mut b = [0u8; 2048];
                let _ = s.read(&mut b);
                let _ = write!(s, "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{reply}", reply.len());
            }
        });
        (format!("http://{addr}/releases/latest"), n)
    }

    fn scratch(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("stella-updates-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(&d).unwrap();
        d
    }

    #[test]
    fn versions_compare_by_number_not_by_letter() {
        assert!(newer("0.6.4", "0.6.3"));
        assert!(newer("v0.6.10", "0.6.9"));
        assert!(newer("0.7", "0.6.9"));
        assert!(!newer("0.6.3", "0.6.3"));
        assert!(!newer("0.6.2", "0.6.3"));
    }

    #[test]
    fn this_versions_notes_have_a_what_is_new_part() {
        let w = whats_new(NOTES);
        assert!(!w.is_empty());
        assert!(!w.contains("-----"));
        assert!(
            whats_new(
                "Title\n=====\n\nWhat is new\n-----------\n- one\n- two\n\nNext\n----\n- no\n"
            ) == "- one\n- two"
        );
    }

    // The four cases names run one after the other: STELLA_RELEASES_URL is read by the process.
    #[test]
    fn a_newer_release_shows_the_same_shows_nothing_a_refusal_asks_nothing_a_dead_network_shows_nothing(
    ) {
        // newer: the line has the version and the page
        let (u, n) = fake("{\"tag_name\":\"v99.0.0\",\"html_url\":\"https://github.com/3d3dcanada/stella-scope-community/releases/tag/v99.0.0\"}");
        // SAFETY: the only test that sets STELLA_RELEASES_URL.
        unsafe { std::env::set_var("STELLA_RELEASES_URL", &u) };
        let up = Updates::open(&scratch("newer"), true);
        assert!(!up.tick(1e9), "not asked yet: no request");
        up.set(Some(true), false);
        assert!(up.tick(1e9));
        assert_eq!(n.load(Ordering::SeqCst), 1);
        assert_eq!(up.view()["newer"]["version"], "99.0.0");
        assert!(!up.tick(1e9 + 3600.0), "once a day");
        assert_eq!(n.load(Ordering::SeqCst), 1);
        // the choice is kept across a restart
        let again = Updates::open(&up.file.parent().unwrap().to_path_buf(), true);
        assert_eq!(again.state().check, Some(true));

        // the same version: nothing shown
        let same: &'static str = Box::leak(format!("{{\"tag_name\":\"v{VERSION}\",\"html_url\":\"https://github.com/3d3dcanada/stella-scope-community/releases/tag/v{VERSION}\"}}").into_boxed_str());
        let (u, n) = fake(same);
        unsafe { std::env::set_var("STELLA_RELEASES_URL", &u) };
        let up = Updates::open(&scratch("same"), true);
        up.set(Some(true), false);
        assert!(up.tick(1e9));
        assert_eq!(n.load(Ordering::SeqCst), 1);
        assert!(up.view()["newer"].is_null());

        // refused: no request at all, ever
        let (u, n) = fake("{}");
        unsafe { std::env::set_var("STELLA_RELEASES_URL", &u) };
        let up = Updates::open(&scratch("refused"), true);
        up.set(Some(false), false);
        for day in 0..5 {
            assert!(!up.tick(1e9 + day as f64 * DAY * 2.0));
        }
        std::thread::sleep(Duration::from_millis(100));
        assert_eq!(
            n.load(Ordering::SeqCst),
            0,
            "a refused choice sends nothing"
        );

        // a dead network: nothing shown, tried again the next day
        let dead = TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = dead.local_addr().unwrap();
        drop(dead);
        unsafe { std::env::set_var("STELLA_RELEASES_URL", format!("http://{addr}/x")) };
        let up = Updates::open(&scratch("dead"), true);
        up.set(Some(true), false);
        assert!(up.tick(1e9));
        assert!(up.view()["newer"].is_null());
        assert_eq!(up.state().last_try, 1e9);
        assert!(!up.tick(1e9 + 60.0));
        assert!(up.tick(1e9 + DAY));
    }

    #[test]
    fn a_reply_that_is_not_a_release_is_refused() {
        let (u, _) = fake(
            "{\"tag_name\":\"v1.0.0<script>\",\"html_url\":\"https://github.com/3d3dcanada/x\"}",
        );
        assert!(fetch(&u).is_err());
        let (u, _) = fake("{\"tag_name\":\"v1.0.0\",\"html_url\":\"https://evil.example/x\"}");
        assert!(fetch(&u).is_err());
    }

    #[test]
    fn the_notes_of_this_version_show_until_seen() {
        let up = Updates::open(&scratch("seen"), true);
        assert!(up.view()["whats_new"].is_string());
        assert_eq!(up.view()["asked"], false);
        assert_eq!(up.view()["check"], true, "the pop-up's choice is yes");
        up.set(Some(false), true);
        assert!(up.view()["whats_new"].is_null());
        assert_eq!(up.view()["check"], false);
    }
}
