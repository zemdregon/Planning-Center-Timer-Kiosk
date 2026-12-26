//! Selections in the cue editor refer to saved IDs, never the current order.
use serde_json::{Value, json};

pub const WHEN: &[(&str, &str)] = &[
    ("start", "Item starts"),
    ("remaining", "Time remaining"),
    ("overtime", "Item goes overtime"),
    ("hold", "Hold starts"),
    ("release", "Hold ends"),
];
pub const ACTION: &[(&str, &str)] = &[
    ("macro", "Run macro"),
    ("stage", "Show stage message"),
    ("clear", "Clear stage message"),
    ("timerStart", "Start timer"),
    ("timerStop", "Stop timer"),
];

pub fn value_title(action: &str) -> Option<&'static str> {
    match action {
        "macro" => Some("Macro ID"),
        "stage" => Some("Stage message"),
        "timerStart" | "timerStop" => Some("Timer ID"),
        _ => None,
    }
}

pub fn list(value: &Value) -> &[Value] {
    value.as_array().map_or(&[], Vec::as_slice)
}

pub fn describe(cue: &Value) -> String {
    let label = |choices: &[(&str, &'static str)], key: &str| {
        choices
            .iter()
            .find(|(value, _)| cue[key] == *value)
            .map_or("", |(_, text)| *text)
    };
    let when = match cue["seconds"].as_u64() {
        Some(seconds) => format!("{seconds} s left"),
        None => label(WHEN, "when").to_owned(),
    };
    let mut result = format!("{when} · {}", label(ACTION, "action"));
    if let Some(value) = cue["value"].as_str() {
        result.push_str(" · ");
        result.push_str(value);
    }
    result
}

pub fn item_name(items: &[Value], id: &Value) -> String {
    match items.iter().enumerate().find(|(_, item)| item["id"] == *id) {
        Some((at, item)) => title(at, item),
        None => format!("Unmatched item · {}", id.as_str().unwrap_or_default()),
    }
}

pub fn title(at: usize, item: &Value) -> String {
    format!(
        "{}. {}",
        at + 1,
        item["title"].as_str().unwrap_or("Untitled item")
    )
}

pub fn update(data: &Value, index: Option<usize>, change: Option<Value>) -> Value {
    let mut cues = list(&data["cues"]).to_vec();
    match (index, change) {
        (Some(at), Some(mut cue)) => {
            cue["id"] = cues[at]["id"].clone();
            cues[at] = cue;
        }
        (Some(at), None) => drop(cues.remove(at)),
        (None, Some(cue)) => cues.push(cue),
        (None, None) => {}
    }
    json!({ "serviceId": data["serviceId"], "revision": data["revision"], "cues": cues })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn timer_actions_use_the_presenter_timer_id() {
        for (action, title) in [("timerStart", "Start timer"), ("timerStop", "Stop timer")] {
            let cue = json!({ "when": "start", "action": action, "value": "Timer_1-A" });
            assert_eq!(value_title(action), Some("Timer ID"));
            assert_eq!(describe(&cue), format!("Item starts · {title} · Timer_1-A"));
        }
        assert_eq!(value_title("clear"), None);
        assert_eq!(value_title("macro"), Some("Macro ID"));
    }

    #[test]
    fn revisions_and_cue_ids_survive_edits_and_removal() {
        let first = json!({ "id": "one", "itemId": "3", "when": "start", "action": "clear" });
        let second = json!({ "id": "two", "itemId": "12", "when": "release", "action": "macro", "value": "reset" });
        let data = json!({ "serviceId": "s", "revision": "original", "cues": [first, second] });
        let change = json!({ "itemId": "13", "when": "remaining", "seconds": 60, "action": "stage", "value": "Next" });
        let added = update(&data, None, Some(change.clone()));
        assert_eq!(added["cues"], json!([first, second, change]));
        let edited = update(&data, Some(0), Some(change));
        assert_eq!(edited["cues"][0]["id"], "one");
        assert_eq!(
            describe(&edited["cues"][0]),
            "60 s left · Show stage message · Next"
        );
        assert_eq!(
            update(&edited, Some(0), None),
            json!({ "serviceId": "s", "revision": "original", "cues": [second] })
        );
    }

    #[test]
    fn repeated_titles_and_missing_items_do_not_change_the_match() {
        let items = json!([{ "id": "10", "title": "Song" }, { "id": "5", "title": "Song" }]);
        assert_eq!(item_name(list(&items), &json!("5")), "2. Song");
        assert_eq!(item_name(list(&items), &json!("1")), "Unmatched item · 1");
    }
}
