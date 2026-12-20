# Used once (2026-12-20) on scratch copies of integrations/blend-v2 (upstream and
# the SDK-30 fork) to check test_backstop_swap does the same work on both SDKs.
# Never applied to the committed tree. Results: proofs/blend-v2-swapcheck.json.
#   python scripts/blend-swapcheck-instrument.py <test_backstop_swap.rs> <label>
#   cargo test -p test-suites --test test_backstop_swap -- --nocapture --test-threads=1
# Temporary instrumentation for test_backstop_swap.rs (never committed).
# Counts every executed assertion, logs the value each one checked, times the
# snapshot load and the whole test, and writes /work/swapcheck-<test>.txt.
import sys
p, label = sys.argv[1], sys.argv[2]
t = open(p, encoding='utf-8', newline='').read()
nl = '\r\n' if '\r\n' in t else '\n'
t = t.replace('assertions::{assert_approx_eq_abs, assert_approx_eq_rel},',
              'assertions::{assert_approx_eq_abs as orig_abs, assert_approx_eq_rel as orig_rel},')
head = '''
// ---- TEMPORARY swapcheck instrumentation ----
thread_local! {
    static LOG: std::cell::RefCell<std::vec::Vec<std::string::String>> = std::cell::RefCell::new(std::vec::Vec::new());
}
fn rec(kind: &str, v: std::string::String) { LOG.with(|l| l.borrow_mut().push(format!("{kind} {v}"))); }
macro_rules! assert_eq {
    ($l:expr, $r:expr $(,)?) => {{ let (a, b) = (&$l, &$r); rec("eq", format!("{:?}", a)); ::core::assert_eq!(a, b); }};
    ($l:expr, $r:expr, $($m:tt)+) => {{ let (a, b) = (&$l, &$r); rec("eq", format!("{:?}", a)); ::core::assert_eq!(a, b, $($m)+); }};
}
macro_rules! assert {
    ($c:expr $(,)?) => {{ rec("assert", format!("{}", stringify!($c).len())); ::core::assert!($c); }};
    ($c:expr, $($m:tt)+) => {{ rec("assert", format!("{}", stringify!($c).len())); ::core::assert!($c, $($m)+); }};
}
fn assert_approx_eq_abs<T>(a: T, b: T, d: T) where T: PartialOrd + core::ops::Add<Output = T> + core::ops::Sub<Output = T> + Copy + core::fmt::Debug {
    rec("abs", format!("{:?}", a)); orig_abs(a, b, d);
}
fn assert_approx_eq_rel(a: i128, b: i128, d: i128) { rec("rel", format!("{:?}", a)); orig_rel(a, b, d); }
struct Report { name: &'static str, start: std::time::Instant, load: std::time::Duration }
impl Drop for Report {
    fn drop(&mut self) {
        let total = self.start.elapsed();
        let lines = LOG.with(|l| l.borrow().clone());
        let body = lines.join("\\n");
        std::fs::write(format!("/work/swapcheck-{}.txt", self.name), &body).unwrap();
        eprintln!("SWAPCHECK {} LABEL={} assertions={} snapshot_load_ms={} total_ms={} panicking={}",
            self.name, "LABEL", lines.len(), self.load.as_millis(), total.as_millis(), std::thread::panicking());
    }
}
// ---- end instrumentation ----
'''.replace('LABEL', label).replace('\n', nl)
i = t.index('#[test]')
t = t[:i] + head.lstrip() + nl + t[i:]
for name in ['test_v1_to_v2_backstop_swap_past_max_emissions', 'test_v1_to_v2_backstop_swap']:
    sig = f'fn {name}() {{'
    j = t.index(sig) + len(sig)
    k = t.index('let env = snapshot::env_from_snapshot();', j)
    end = k + len('let env = snapshot::env_from_snapshot();')
    t = t[:k] + f'let __t0 = std::time::Instant::now(); let env = snapshot::env_from_snapshot(); let _report = Report {{ name: "{name}", start: __t0, load: __t0.elapsed() }};' + t[end:]
open(p, 'w', encoding='utf-8', newline='').write(t)
print('instrumented', p)
