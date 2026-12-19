//! OS keychain access: macOS Keychain, Windows Credential Manager and
//! Linux Secret Service (via the keyring crate's native stores).
//!
//! Values are stored as generic passwords under one service name. The
//! frontend handles chunking so entries stay small enough for Windows
//! Credential Manager and writes no tokens anywhere else.

const SERVICE: &str = "croft.click desktop";

fn entry(account: &str) -> Result<keyring::Entry, String> {
    keyring::Entry::new(SERVICE, account).map_err(|err| format!("keychain unavailable: {err}"))
}

#[tauri::command]
pub fn keychain_get(account: String) -> Result<Option<String>, String> {
    match entry(&account)?.get_password() {
        Ok(value) => Ok(Some(value)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(err) => Err(format!("could not read from the keychain: {err}")),
    }
}

#[tauri::command]
pub fn keychain_set(account: String, value: String) -> Result<(), String> {
    entry(&account)?
        .set_password(&value)
        .map_err(|err| format!("could not save to the keychain: {err}"))
}

#[tauri::command]
pub fn keychain_delete(account: String) -> Result<(), String> {
    match entry(&account)?.delete_credential() {
        Ok(()) => Ok(()),
        Err(keyring::Error::NoEntry) => Ok(()),
        Err(err) => Err(format!("could not remove from the keychain: {err}")),
    }
}
