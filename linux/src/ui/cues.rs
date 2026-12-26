//! Automatic ProPresenter cues. The kiosk is the only sender, including for tests.
mod model;

use super::{
    session::{Outcome, Session, clock},
    widgets::{Rows, ask, button, confirm, group, icon_button, page, row, spawn},
};
use adw::prelude::*;
use gtk::glib::{self, clone};
use model::{ACTION, WHEN, describe, item_name, list};
use serde_json::{Value, json};
use std::{
    cell::{Cell, RefCell},
    rc::Rc,
};

fn event(event: &Value) -> String {
    let label = match event["status"].as_str() {
        Some("missed") => "Missed",
        Some("failed") => "Failed",
        Some("sent") => "Sent",
        _ => "Next",
    };
    format!(
        "{label} · {} · {}",
        clock(event["at"].as_f64().unwrap_or_default(), false),
        describe(&event["cue"])
    )
}

/// Keep the same one-click stop on the timer and the setup page, even during a hold.
pub fn control(session: &Rc<Session>) -> adw::ActionRow {
    let status = row("ProPresenter cues", "");
    let toggle = button("Turn on", "");
    status.add_suffix(&toggle);
    toggle.connect_clicked(clone!(
        #[strong]
        session,
        move |button| {
            let Some(timer) = session.timer() else { return };
            let state = timer.automation();
            let body =
                json!({ "enabled": state["enabled"] != true, "revision": state["revision"] });
            let own = session.clone();
            button.set_sensitive(false);
            session.attempt(button, async move {
                own.change("cues/enabled", body).await.map(drop)
            });
        }
    ));
    session.watch(
        &status,
        clone!(
            #[weak]
            toggle,
            move |status, session| {
                let Some(timer) = session.timer() else { return };
                let state = timer.automation();
                let enabled = state["enabled"] == true;
                let configured = state["configured"] == true;
                toggle.set_sensitive(timer.control().can_toggle_cues(enabled, configured));
                toggle.set_label(if enabled { "Turn off" } else { "Turn on" });
                if enabled {
                    toggle.add_css_class("destructive-action")
                } else {
                    toggle.remove_css_class("destructive-action")
                }
                let mut lines = vec![match (enabled, configured) {
                    (true, _) => "On".to_owned(),
                    (_, true) => "Off".to_owned(),
                    _ => "Set up a connection and cue in ProPresenter settings.".to_owned(),
                }];
                if let Some(problem) = list(&state["recent"])
                    .iter()
                    .find(|entry| entry["status"] != "sent")
                {
                    lines.push(event(problem));
                }
                if state["next"].is_object() {
                    lines.push(event(&state["next"]));
                }
                status.set_subtitle(&lines.join("\n"));
            }
        ),
    );
    status
}

pub fn settings(session: &Rc<Session>) -> gtk::Widget {
    let view = adw::ToolbarView::new();
    view.add_top_bar(&adw::HeaderBar::new());
    view.add_top_bar(&super::pages::control_banner(session));
    // Fetch definitions only when the service or definitions change. The
    // timer already has the live results, so polling never resets the editor.
    let requested = Rc::new(RefCell::new(Value::Null));
    view.connect_map(clone!(
        #[strong]
        requested,
        move |_| {
            requested.replace(Value::Null);
        }
    ));
    session.watch(&view, move |view, session| {
        let Some(timer) = session.timer() else { return };
        let revision = &timer.automation()["revision"];
        if !view.is_mapped() || &*requested.borrow() == revision {
            return;
        }
        requested.replace(revision.clone());
        let (own, view, wanted) = (session.clone(), view.clone(), revision.clone());
        view.set_sensitive(false);
        spawn(async move {
            let data = own.get("cues").await;
            if own
                .timer()
                .is_none_or(|timer| timer.automation()["revision"] != wanted)
            {
                return;
            }
            view.set_sensitive(true);
            match data {
                Ok(data) => view.set_content(Some(&editor(&own, Rc::new(data)))),
                Err(message) => view.set_content(Some(
                    &adw::StatusPage::builder()
                        .title("Could not load cues")
                        .description(message)
                        .build(),
                )),
            }
        });
    });
    view.upcast()
}

#[derive(Clone, Copy)]
enum Command {
    Connect,
    Disconnect,
    Edit(Option<usize>),
    Remove(usize),
    Test(usize),
}

fn editor(session: &Rc<Session>, data: Rc<Value>) -> gtk::ScrolledWindow {
    let wire = |button: gtk::Button, command| {
        let pending = Rc::new(Cell::new(false));
        button.connect_clicked(clone!(
            #[strong]
            session,
            #[strong]
            data,
            move |button| {
                if pending.replace(true) {
                    return;
                }
                let (parent, session, data) = (button.clone(), session.clone(), data.clone());
                let (own, pending) = (session.clone(), pending.clone());
                session.attempt(button, async move {
                    parent.set_sensitive(false);
                    let result = perform(&parent, &own, &data, command).await;
                    pending.set(false);
                    parent.set_sensitive(true);
                    result
                });
            }
        ));
        button
    };
    let settings = group("");
    settings.add(&control(session));
    let connection = &data["connection"];
    let connected = connection.is_object();
    let address = connection["address"].as_str().map_or_else(
        || "Not set up".into(),
        |ip| format!("{ip}:{}", connection["port"]),
    );
    let target = row("Connection", &address);
    target.add_suffix(&wire(
        button(if connected { "Edit…" } else { "Set up…" }, ""),
        Command::Connect,
    ));
    if connected {
        target.add_suffix(&wire(
            icon_button("user-trash-symbolic", "Remove connection", "flat"),
            Command::Disconnect,
        ));
    }
    settings.add(&target);
    let saved = group("Saved cues");
    saved.set_description(Some("Saving changes turns off automatic cues."));
    if let Some(timer) = session.timer().filter(|timer| timer.loaded()) {
        saved.add(&row("Loaded service", timer.text("name")));
    }
    let items = list(&data["items"]);
    let cues = list(&data["cues"]);
    let add = wire(button("Add cue…", "suggested-action"), Command::Edit(None));
    add.set_sensitive(!items.is_empty() && cues.len() < 50);
    saved.set_header_suffix(Some(&add));
    if cues.is_empty() {
        saved.add(&row(
            if items.is_empty() {
                "Load a service with plan items first."
            } else {
                "No cues saved for this service."
            },
            "",
        ));
    }
    for (at, cue) in cues.iter().enumerate() {
        let entry = row(&item_name(items, &cue["itemId"]), &describe(cue));
        let send = wire(button("Send now…", ""), Command::Test(at));
        session.watch(&send, move |send, session| {
            send.set_sensitive(
                connected
                    && session
                        .timer()
                        .is_some_and(|timer| !timer.held() && timer.control().can_operate()),
            );
        });
        entry.add_suffix(&send);
        entry.add_suffix(&wire(
            icon_button("document-edit-symbolic", "Edit cue", "flat"),
            Command::Edit(Some(at)),
        ));
        entry.add_suffix(&wire(
            icon_button("user-trash-symbolic", "Remove cue", "flat"),
            Command::Remove(at),
        ));
        saved.add(&entry);
    }
    let recent = group("Recent automatic cues");
    let rows = Rows::new(&recent);
    session.watch(&recent, move |recent, session| {
        let Some(timer) = session.timer() else { return };
        let events = &timer.automation()["recent"];
        recent.set_visible(!list(events).is_empty());
        rows.show(events.to_string(), || {
            list(events)
                .iter()
                .map(|entry| {
                    row(
                        &item_name(list(&data["items"]), &entry["cue"]["itemId"]),
                        &event(entry),
                    )
                    .upcast()
                })
                .collect()
        });
    });
    page(&[&settings, &saved, &recent])
}

async fn perform(
    parent: &gtk::Button,
    session: &Rc<Session>,
    data: &Value,
    command: Command,
) -> Outcome {
    let revision = &data["revision"];
    let (path, body) = match command {
        Command::Connect => {
            let fields = group("");
            let connection = &data["connection"];
            let address = adw::EntryRow::builder()
                .title("Private IPv4 address")
                .text(connection["address"].as_str().unwrap_or_default())
                .build();
            let port = adw::SpinRow::with_range(1., 65535., 1.);
            port.set_title("Port");
            port.set_value(connection["port"].as_f64().unwrap_or(1025.));
            fields.add(&address);
            fields.add(&port);
            if !ask(
                parent,
                "ProPresenter connection",
                "Use a trusted network. ProPresenter receives cues without encryption.",
                "Save",
                &fields,
            )
            .await
            {
                return Ok(());
            }
            (
                "cues/connections",
                json!({ "revision": revision, "connection": { "address": address.text().trim(), "port": port.value() as u16 } }),
            )
        }
        Command::Disconnect => {
            if !confirm(
                parent,
                "Remove connection?",
                "Saved cues stay with each service.",
                "Remove",
                true,
            )
            .await
            {
                return Ok(());
            }
            (
                "cues/connections",
                json!({ "revision": revision, "connection": null }),
            )
        }
        Command::Edit(at) => {
            let Some(cue) = edit(parent, data, at).await else {
                return Ok(());
            };
            ("cues", model::update(data, at, Some(cue)))
        }
        Command::Remove(at) => {
            if !confirm(
                parent,
                "Remove this cue?",
                &describe(&data["cues"][at]),
                "Remove",
                true,
            )
            .await
            {
                return Ok(());
            }
            ("cues", model::update(data, Some(at), None))
        }
        Command::Test(at) => {
            let cue = &data["cues"][at];
            let detail = format!(
                "{}\n\nThis runs the action once, even when automatic cues are off.",
                describe(cue)
            );
            if !confirm(
                parent,
                "Send to ProPresenter now?",
                &detail,
                "Send now",
                false,
            )
            .await
            {
                return Ok(());
            }
            session.post("cues/test", json!({ "revision": revision, "serviceId": data["serviceId"], "id": cue["id"] })).await?;
            if let Some(window) = parent.root().and_downcast::<gtk::Window>() {
                let done = adw::AlertDialog::new(Some("Test cue sent"), None);
                done.add_response("ok", "OK");
                done.present(Some(&window));
            }
            return Ok(());
        }
    };
    session.change(path, body).await.map(drop)
}

fn choice(title: &str, choices: &[(&str, &str)], current: &Value) -> adw::ComboRow {
    let names = choices.iter().map(|(_, name)| *name).collect::<Vec<_>>();
    let selected = choices
        .iter()
        .position(|(id, _)| current == *id)
        .unwrap_or(0);
    adw::ComboRow::builder()
        .title(title)
        .model(&gtk::StringList::new(&names))
        .selected(selected as u32)
        .build()
}

async fn edit(parent: &gtk::Button, data: &Value, at: Option<usize>) -> Option<Value> {
    let cue = at.map_or(&Value::Null, |at| &data["cues"][at]);
    let items = list(&data["items"]);
    let mut labels: Vec<_> = items
        .iter()
        .enumerate()
        .map(|(at, item)| (&item["id"], model::title(at, item)))
        .collect();
    if at.is_some() && !labels.iter().any(|(id, _)| **id == cue["itemId"]) {
        labels.push((&cue["itemId"], item_name(items, &cue["itemId"])));
    }
    let options = labels
        .iter()
        .map(|(id, label)| (id.as_str().unwrap_or_default(), label.as_str()))
        .collect::<Vec<_>>();
    if options.is_empty() {
        return None;
    }
    let item = choice("Service item", &options, &cue["itemId"]);
    let when = choice("When", WHEN, &cue["when"]);
    let seconds = adw::SpinRow::with_range(1., 86400., 1.);
    seconds.set_title("Seconds left");
    seconds.set_value(cue["seconds"].as_f64().unwrap_or(60.));
    let action = choice("Action", ACTION, &cue["action"]);
    let value = adw::EntryRow::builder()
        .text(cue["value"].as_str().unwrap_or_default())
        .build();
    let show_seconds = clone!(
        #[weak]
        seconds,
        move |when: &adw::ComboRow| {
            seconds.set_visible(
                WHEN.get(when.selected() as usize)
                    .is_some_and(|(key, _)| *key == "remaining"),
            );
        }
    );
    show_seconds(&when);
    when.connect_selected_notify(show_seconds);
    let show_value = clone!(
        #[weak]
        value,
        move |action: &adw::ComboRow| {
            let Some(&(name, _)) = ACTION.get(action.selected() as usize) else {
                return;
            };
            value.set_title(if name == "stage" {
                "Stage message"
            } else {
                "Macro ID"
            });
            value.set_visible(name != "clear");
        }
    );
    show_value(&action);
    action.connect_selected_notify(show_value);
    let fields = group("");
    fields.add(&item);
    fields.add(&when);
    fields.add(&seconds);
    fields.add(&action);
    fields.add(&value);
    if !ask(
        parent,
        if at.is_some() { "Edit cue" } else { "Add cue" },
        "",
        "Save",
        &fields,
    )
    .await
    {
        return None;
    }
    let mut change = json!({
        "itemId": options.get(item.selected() as usize)?.0,
        "when": WHEN.get(when.selected() as usize)?.0,
        "action": ACTION.get(action.selected() as usize)?.0,
    });
    if change["when"] == "remaining" {
        change["seconds"] = (seconds.value() as u32).into();
    }
    if change["action"] != "clear" {
        change["value"] = value.text().as_str().into();
    }
    Some(change)
}
