//! One-shot loopback HTTP listener for AT Protocol OAuth redirects.
//!
//! Listens on 127.0.0.1 only, accepts one `/oauth/callback` redirect, writes a
//! small HTML page telling the person they can return to the app, and hands
//! the query string back to the webview. The query contains the short-lived
//! code and state; tokens are exchanged by the OAuth client in the webview and
//! stored in the OS keychain. Nothing is written to disk.

use std::collections::HashMap;
use std::io::{Read, Write};
use std::net::{Shutdown, TcpListener, TcpStream};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Condvar, Mutex};
use std::thread;
use std::time::{Duration, Instant};
use tauri::State;
use url::Url;

const CALLBACK_PATH: &str = "/oauth/callback";
const POLL_INTERVAL: Duration = Duration::from_millis(20);
const READ_TIMEOUT: Duration = Duration::from_secs(2);

#[derive(Clone, Default)]
pub struct OAuthState {
    listeners: Arc<Mutex<HashMap<u16, Arc<ListenerSlot>>>>,
}

#[derive(Default)]
struct ListenerSlot {
    outcome: Mutex<Option<Result<String, String>>>,
    ready: Condvar,
    cancel: AtomicBool,
}

impl ListenerSlot {
    fn finish(&self, result: Result<String, String>) {
        let mut guard = self.outcome.lock().unwrap_or_else(|err| err.into_inner());
        if guard.is_none() {
            *guard = Some(result);
        }
        self.ready.notify_all();
    }
}

fn escape_html(text: &str) -> String {
    text.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&#39;")
}

fn result_page(ok: bool, detail: &str) -> String {
    let title = if ok { "Signed in" } else { "Sign-in not completed" };
    let heading = title;
    let body = if ok {
        "You can close this tab and return to croft.click."
    } else {
        "You can close this tab and return to croft.click to try again."
    };
    format!(
        "<!doctype html>\n<html lang=\"en-GB\">\n<head>\n<meta charset=\"utf-8\">\n<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">\n<title>{title} | croft.click</title>\n<style>\nbody{{margin:0;min-height:100vh;display:grid;place-items:center;background:#06080d;color:#f5f5f4;font:16px/1.6 Inter,system-ui,-apple-system,sans-serif}}\nmain{{max-width:32rem;margin:1.5rem;padding:2rem;border:1px solid #1e2336;border-radius:18px;background:linear-gradient(180deg,#131726,#0b0e16);text-align:center}}\nh1{{font-size:1.4rem;margin:0 0 .6rem;color:{accent}}}\np{{margin:.4rem 0;color:#a09b95}}\n.detail{{color:#f5f5f4;word-break:break-word}}\n</style>\n</head>\n<body>\n<main>\n<h1>{heading}</h1>\n<p class=\"detail\">{detail}</p>\n<p>{body}</p>\n</main>\n</body>\n</html>\n",
        accent = if ok { "#7b8cf7" } else { "#f87171" },
        detail = escape_html(detail),
    )
}

fn respond(stream: &mut TcpStream, status: &str, content_type: &str, body: &str) {
    let response = format!(
        "HTTP/1.1 {status}\r\nContent-Type: {content_type}\r\nContent-Length: {}\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n{body}",
        body.len()
    );
    let _ = stream.write_all(response.as_bytes());
    let _ = stream.flush();
}

struct Callback {
    query: String,
    ok: bool,
    detail: String,
}

/// Handle one HTTP request target. Returns `None` when the request was not for
/// the OAuth callback path (for example a browser's favicon request).
fn handle_target(target: &str) -> Option<Callback> {
    let url = Url::parse(&format!("http://127.0.0.1{target}")).ok()?;
    if url.path() != CALLBACK_PATH {
        return None;
    }
    let query = url.query().unwrap_or("").to_string();
    let mut error: Option<String> = None;
    let mut description: Option<String> = None;
    let mut code: Option<String> = None;
    for (key, value) in url.query_pairs() {
        match key.as_ref() {
            "error" => error = Some(value.into_owned()),
            "error_description" => description = Some(value.into_owned()),
            "code" => code = Some(value.into_owned()),
            _ => {}
        }
    }
    let ok = error.is_none() && code.is_some();
    let detail = match (&error, &description) {
        (Some(_), Some(description)) => description.clone(),
        (Some(error), None) => error.clone(),
        _ if ok => "croft.click is connected to your account.".to_string(),
        _ => "The sign-in response did not include a code.".to_string(),
    };
    Some(Callback { query, ok, detail })
}

fn serve_listener(listener: TcpListener, slot: Arc<ListenerSlot>, timeout: Duration) {
    let deadline = Instant::now() + timeout;
    loop {
        if slot.cancel.load(Ordering::SeqCst) {
            slot.finish(Err("Sign-in was cancelled.".to_string()));
            return;
        }
        if Instant::now() >= deadline {
            slot.finish(Err(
                "Timed out waiting for the browser sign-in. Try again.".to_string(),
            ));
            return;
        }
        match listener.accept() {
            Ok((mut stream, _)) => {
                let _ = stream.set_nonblocking(false);
                let _ = stream.set_read_timeout(Some(READ_TIMEOUT));
                let mut request_bytes = Vec::new();
                let mut buffer = [0u8; 16 * 1024];
                loop {
                    match stream.read(&mut buffer) {
                        Ok(0) => break,
                        Ok(read) => {
                            request_bytes.extend_from_slice(&buffer[..read]);
                            if request_bytes.windows(4).any(|window| window == b"\r\n\r\n") {
                                break;
                            }
                            if request_bytes.len() >= 64 * 1024 {
                                break;
                            }
                        }
                        Err(err) if err.kind() == std::io::ErrorKind::Interrupted => continue,
                        Err(_) => break,
                    }
                }
                if request_bytes.is_empty() {
                    continue;
                }
                let request = String::from_utf8_lossy(&request_bytes);
                let target = request
                    .lines()
                    .next()
                    .and_then(|line| line.split_whitespace().nth(1))
                    .unwrap_or("/");
                match handle_target(target) {
                    None => {
                        respond(&mut stream, "404 Not Found", "text/plain; charset=utf-8", "Not found");
                    }
                    Some(callback) => {
                        respond(
                            &mut stream,
                            "200 OK",
                            "text/html; charset=utf-8",
                            &result_page(callback.ok, &callback.detail),
                        );
                        let _ = stream.shutdown(Shutdown::Write);
                        slot.finish(Ok(callback.query));
                        return;
                    }
                }
                let _ = stream.shutdown(Shutdown::Write);
            }
            Err(err) if err.kind() == std::io::ErrorKind::WouldBlock => {
                thread::sleep(POLL_INTERVAL);
            }
            Err(err) => {
                slot.finish(Err(format!("The sign-in listener stopped: {err}")));
                return;
            }
        }
    }
}

#[tauri::command]
pub fn oauth_listen_start(
    port: u16,
    timeout_ms: u64,
    state: State<'_, OAuthState>,
) -> Result<(), String> {
    if port == 0 {
        return Err("A sign-in port is required.".to_string());
    }
    let mut listeners = state.listeners.lock().unwrap_or_else(|err| err.into_inner());
    if listeners.contains_key(&port) {
        return Err("A sign-in is already in progress.".to_string());
    }
    let listener = TcpListener::bind(("127.0.0.1", port)).map_err(|err| {
        if err.kind() == std::io::ErrorKind::AddrInUse {
            format!("Port {port} is already in use. Close whatever is using it and try again.")
        } else {
            format!("Could not start the sign-in listener on port {port}: {err}")
        }
    })?;
    listener
        .set_nonblocking(true)
        .map_err(|err| format!("Could not prepare the sign-in listener: {err}"))?;

    let slot = Arc::new(ListenerSlot::default());
    listeners.insert(port, Arc::clone(&slot));
    drop(listeners);

    let shared = Arc::clone(&state.listeners);
    let timeout = Duration::from_millis(timeout_ms);
    thread::spawn(move || {
        serve_listener(listener, Arc::clone(&slot), timeout);
        let mut map = shared.lock().unwrap_or_else(|err| err.into_inner());
        if map.get(&port).is_some_and(|entry| Arc::ptr_eq(entry, &slot)) {
            map.remove(&port);
        }
    });
    Ok(())
}

#[tauri::command]
pub async fn oauth_listen_wait(port: u16, state: State<'_, OAuthState>) -> Result<String, String> {
    let slot = {
        let listeners = state.listeners.lock().unwrap_or_else(|err| err.into_inner());
        listeners
            .get(&port)
            .cloned()
            .ok_or_else(|| "No sign-in is in progress. Start again.".to_string())?
    };
    let wait_slot = Arc::clone(&slot);
    tauri::async_runtime::spawn_blocking(move || {
        let mut guard = wait_slot
            .outcome
            .lock()
            .unwrap_or_else(|err| err.into_inner());
        loop {
            if let Some(result) = guard.take() {
                return result;
            }
            let (next, _) = wait_slot
                .ready
                .wait_timeout(guard, Duration::from_millis(500))
                .unwrap_or_else(|err| err.into_inner());
            guard = next;
        }
    })
    .await
    .map_err(|err| format!("The sign-in listener stopped unexpectedly: {err}"))?
}

#[tauri::command]
pub fn oauth_listen_cancel(port: u16, state: State<'_, OAuthState>) -> Result<(), String> {
    let slot = {
        let listeners = state.listeners.lock().unwrap_or_else(|err| err.into_inner());
        listeners.get(&port).cloned()
    };
    if let Some(slot) = slot {
        slot.cancel.store(true, Ordering::SeqCst);
        slot.finish(Err("Sign-in was cancelled.".to_string()));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn send_callback(address: std::net::SocketAddr, target: &str) -> String {
        let mut stream = TcpStream::connect(address).expect("connect to loopback listener");
        stream
            .set_read_timeout(Some(Duration::from_secs(2)))
            .unwrap();
        let request = format!("GET {target} HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n");
        stream.write_all(request.as_bytes()).unwrap();
        let mut response = String::new();
        stream.read_to_string(&mut response).unwrap();
        response
    }

    #[test]
    fn accepts_a_request_split_across_reads() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let address = listener.local_addr().unwrap();
        listener.set_nonblocking(true).unwrap();
        let slot = Arc::new(ListenerSlot::default());
        let thread_slot = Arc::clone(&slot);
        let server = thread::spawn(move || serve_listener(listener, thread_slot, Duration::from_secs(5)));

        let mut stream = TcpStream::connect(address).expect("connect to loopback listener");
        stream
            .set_read_timeout(Some(Duration::from_secs(2)))
            .unwrap();
        stream
            .write_all(b"GET /oauth/callback?code=split&state=one HTTP/1.1\r\nHost: 127.0.0.1\r\n")
            .unwrap();
        thread::sleep(Duration::from_millis(30));
        stream.write_all(b"\r\n").unwrap();

        let mut response = String::new();
        stream.read_to_string(&mut response).unwrap();
        assert!(response.starts_with("HTTP/1.1 200"));
        assert!(response.contains("Signed in"));
        server.join().unwrap();
        assert_eq!(
            slot.outcome.lock().unwrap().take(),
            Some(Ok("code=split&state=one".to_string()))
        );
    }

    #[test]
    fn accepts_the_callback_and_returns_the_query() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let address = listener.local_addr().unwrap();
        listener.set_nonblocking(true).unwrap();
        let slot = Arc::new(ListenerSlot::default());
        let thread_slot = Arc::clone(&slot);
        let server = thread::spawn(move || serve_listener(listener, thread_slot, Duration::from_secs(5)));

        let not_found = send_callback(address, "/favicon.ico");
        assert!(not_found.starts_with("HTTP/1.1 404"));
        assert!(slot.outcome.lock().unwrap().is_none());

        let response = send_callback(
            address,
            "/oauth/callback?code=abc&state=xyz&iss=https%3A%2F%2Fpds.test",
        );
        assert!(response.starts_with("HTTP/1.1 200"));
        assert!(response.contains("Signed in"));
        assert!(!response.contains("abc"), "the page must not echo the code");
        server.join().unwrap();
        assert_eq!(
            slot.outcome.lock().unwrap().take(),
            Some(Ok("code=abc&state=xyz&iss=https%3A%2F%2Fpds.test".to_string()))
        );
    }

    #[test]
    fn escapes_error_descriptions_in_the_page() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let address = listener.local_addr().unwrap();
        listener.set_nonblocking(true).unwrap();
        let slot = Arc::new(ListenerSlot::default());
        let thread_slot = Arc::clone(&slot);
        let server = thread::spawn(move || serve_listener(listener, thread_slot, Duration::from_secs(5)));

        let response = send_callback(
            address,
            "/oauth/callback?error=access_denied&error_description=%3Cb%3Eno%3C%2Fb%3E",
        );
        assert!(response.contains("Sign-in not completed"));
        assert!(!response.contains("<b>no</b>"));
        assert!(response.contains("&lt;b&gt;no&lt;/b&gt;"));
        server.join().unwrap();
        assert_eq!(
            slot.outcome.lock().unwrap().take(),
            Some(Ok("error=access_denied&error_description=%3Cb%3Eno%3C%2Fb%3E".to_string()))
        );
    }

    #[test]
    fn times_out_when_nobody_returns() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        listener.set_nonblocking(true).unwrap();
        let slot = Arc::new(ListenerSlot::default());
        serve_listener(listener, Arc::clone(&slot), Duration::from_millis(40));
        let outcome = slot.outcome.lock().unwrap().take();
        match outcome {
            Some(Err(message)) => assert!(message.contains("Timed out")),
            other => panic!("expected a timeout, got {other:?}"),
        };
    }

    #[test]
    fn html_is_escaped() {
        assert_eq!(escape_html("<b>&\"'"), "&lt;b&gt;&amp;&quot;&#39;");
    }
}
