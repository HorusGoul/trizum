//! Rust/WASM consumers receive the result of @trizum/storage's openStorage.
//! Reuse the browser's existing database, connection recovery and synchronous preferences.
use js_sys::{Array, Uint8Array};
use wasm_bindgen::prelude::*;

#[wasm_bindgen]
extern "C" {
    pub type WebStore;
    #[wasm_bindgen(method, getter)]
    pub fn documents(this: &WebStore) -> Documents;
    #[wasm_bindgen(method, getter)]
    pub fn preferences(this: &WebStore) -> Preferences;

    pub type Documents;
    #[wasm_bindgen(method, catch)]
    pub async fn load(this: &Documents, key: &Array) -> Result<JsValue, JsValue>;
    #[wasm_bindgen(method, catch)]
    pub async fn save(this: &Documents, key: &Array, bytes: &Uint8Array) -> Result<(), JsValue>;
    #[wasm_bindgen(method, catch)]
    pub async fn remove(this: &Documents, key: &Array) -> Result<(), JsValue>;
    #[wasm_bindgen(method, catch, js_name = loadRange)]
    pub async fn load_range(this: &Documents, prefix: &Array) -> Result<Array, JsValue>;
    #[wasm_bindgen(method, catch, js_name = removeRange)]
    pub async fn remove_range(this: &Documents, prefix: &Array) -> Result<(), JsValue>;

    pub type Preferences;
    #[wasm_bindgen(method, catch, js_name = getItem)]
    pub fn get_item(this: &Preferences, key: &str) -> Result<Option<String>, JsValue>;
    #[wasm_bindgen(method, catch, js_name = setItem)]
    pub fn set_item(this: &Preferences, key: &str, value: &str) -> Result<(), JsValue>;
    #[wasm_bindgen(method, catch, js_name = removeItem)]
    pub fn remove_item(this: &Preferences, key: &str) -> Result<(), JsValue>;
}
