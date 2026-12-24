use crate::Store;
use base64::{engine::general_purpose::STANDARD, Engine};
use serde::{Deserialize, Serialize};
use std::ffi::{c_char, CStr, CString};

#[derive(Deserialize)]
#[serde(
    tag = "operation",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
enum Request {
    Read {
        key: String,
        range: bool,
        #[serde(default)]
        keys_only: bool,
    },
    Write {
        entries: Vec<Entry>,
        insert_only: bool,
    },
    Remove {
        key: String,
        range: bool,
    },
}

#[derive(Serialize, Deserialize)]
struct Entry {
    key: String,
    value: String,
}

fn execute(path: &str, request: &str) -> Result<String, Box<dyn std::error::Error>> {
    let request: Request = serde_json::from_str(request)?;
    let mut store = Store::open(path)?;
    match request {
        Request::Read {
            key,
            range: true,
            keys_only: true,
        } => {
            let entries: Vec<_> = store
                .keys(&key)?
                .into_iter()
                .map(|key| Entry {
                    key,
                    value: String::new(),
                })
                .collect();
            return Ok(serde_json::to_string(&entries)?);
        }
        Request::Read { key, range, .. } => {
            let entries: Vec<_> = store
                .read(&key, range)?
                .into_iter()
                .map(|(key, value)| Entry {
                    key,
                    value: STANDARD.encode(value),
                })
                .collect();
            return Ok(serde_json::to_string(&entries)?);
        }
        Request::Write {
            entries,
            insert_only,
        } => {
            let rows = entries
                .into_iter()
                .map(|entry| STANDARD.decode(entry.value).map(|data| (entry.key, data)))
                .collect::<Result<Vec<_>, _>>()?;
            store.write(&rows, insert_only)?;
        }
        Request::Remove { key, range } => store.remove(&key, range)?,
    }
    Ok("[]".to_owned())
}

// Never pass a panic or a diagnostic containing user data across the ABI.
fn dispatch(path: &str, request: &str) -> Option<String> {
    std::panic::catch_unwind(|| execute(path, request).ok())
        .ok()
        .flatten()
}

/// # Safety
/// Both pointers must reference valid NUL-terminated strings for this call.
/// The caller owns a non-null result and releases it once with trizum_storage_free.
#[no_mangle]
pub unsafe extern "C" fn trizum_storage(
    path: *const c_char,
    request: *const c_char,
) -> *mut c_char {
    if path.is_null() || request.is_null() {
        return std::ptr::null_mut();
    }
    let path = unsafe { CStr::from_ptr(path) }.to_str();
    let request = unsafe { CStr::from_ptr(request) }.to_str();
    match (path, request) {
        (Ok(path), Ok(request)) => dispatch(path, request)
            .and_then(|s| CString::new(s).ok())
            .map_or(std::ptr::null_mut(), CString::into_raw),
        _ => std::ptr::null_mut(),
    }
}

/// # Safety
/// The pointer must be null or a still-owned result of trizum_storage.
#[no_mangle]
pub unsafe extern "C" fn trizum_storage_free(result: *mut c_char) {
    if !result.is_null() {
        drop(unsafe { CString::from_raw(result) });
    }
}

#[cfg(target_os = "android")]
#[no_mangle]
pub extern "system" fn Java_app_trizum_capacitor_TrizumStore_execute(
    mut env: jni::JNIEnv,
    _class: jni::objects::JClass,
    path: jni::objects::JString,
    request: jni::objects::JString,
) -> jni::sys::jstring {
    let run = || -> Option<jni::sys::jstring> {
        let path: String = env.get_string(&path).ok()?.into();
        let request: String = env.get_string(&request).ok()?.into();
        let result = dispatch(&path, &request)?;
        Some(env.new_string(result).ok()?.into_raw())
    };
    std::panic::catch_unwind(std::panic::AssertUnwindSafe(run))
        .ok()
        .flatten()
        .unwrap_or(std::ptr::null_mut())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn bridge_preserves_bytes_and_isolates_prefixes_after_reopen() {
        let path = std::env::temp_dir().join(format!("trizum-{}.sqlite", std::process::id()));
        let path = path.to_str().unwrap();
        let _ = fs::remove_file(path);
        let run = |query| dispatch(path, query).unwrap();

        run(
            r#"{"operation":"write","entries":[{"key":"documents/a/","value":"AP8="},{"key":"documents/a//","value":""},{"key":"documents/a%2Fb/","value":"AQ=="},{"key":"preferences/partyListId/","value":"YQ=="}],"insertOnly":false}"#,
        );
        run(
            r#"{"operation":"write","entries":[{"key":"documents/a/","value":"AQ=="}],"insertOnly":true}"#,
        );
        assert_eq!(
            run(r#"{"operation":"read","key":"documents/a/","range":true}"#),
            r#"[{"key":"documents/a/","value":"AP8="},{"key":"documents/a//","value":""}]"#
        );
        assert_eq!(
            run(r#"{"operation":"read","key":"documents/a/","range":true,"keysOnly":true}"#),
            r#"[{"key":"documents/a/","value":""},{"key":"documents/a//","value":""}]"#
        );
        run(r#"{"operation":"remove","key":"documents/a/","range":true}"#);
        assert_eq!(
            run(r#"{"operation":"read","key":"documents/","range":true}"#),
            r#"[{"key":"documents/a%2Fb/","value":"AQ=="}]"#
        );
        run(r#"{"operation":"remove","key":"documents/","range":true}"#);
        assert_eq!(
            run(r#"{"operation":"read","key":"preferences/partyListId/","range":false}"#),
            r#"[{"key":"preferences/partyListId/","value":"YQ=="}]"#
        );
        assert!(dispatch(path, r#"{"operation":"write","entries":[{"key":"x","value":"AA=="},{"key":"y","value":"!"}],"insertOnly":false}"#).is_none());
        assert_eq!(run(r#"{"operation":"read","key":"x","range":false}"#), "[]");
        fs::remove_file(path).unwrap();
    }
}
