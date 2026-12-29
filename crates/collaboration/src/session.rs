use crate::Error;
use alloy_primitives::{Address, B256};
use domain::{Blend, Strategy, valid_prompt};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Debug, Copy, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Role {
    Host,
    Guest,
}

#[derive(Debug, Copy, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Status {
    Waiting,
    Prompting,
    Generating,
    Approving,
    Minting,
    Completed,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Session {
    pub id: Uuid,
    pub revision: u64,
    pub host: Address,
    pub guest: Option<Address>,
    pub status: Status,
    pub host_prompt: String,
    pub guest_prompt: String,
    pub blending_strategy: Strategy,
    pub prompt_weights: [f64; 2],
    pub image_id: Option<Uuid>,
    #[serde(default)]
    pub is_preview: bool,
    pub host_approved: bool,
    pub guest_approved: bool,
    pub mint_transaction_hash: Option<B256>,
}

#[derive(Deserialize, Debug)]
#[serde(tag = "type", rename_all = "camelCase", deny_unknown_fields)]
pub enum Action {
    Prompt {
        prompt: String,
    },
    Blending {
        strategy: Strategy,
        weights: [f64; 2],
    },
    Generate,
    Approval {
        approved: bool,
    },
}

// Deliberately not deserializable from participant traffic.
pub enum Outcome {
    ImageReady(Uuid),
    GenerationFailed,
    MintConfirmed(B256),
}

impl Session {
    pub(crate) fn new(id: Uuid, host: Address) -> Self {
        Self {
            id,
            host,
            revision: 0,
            guest: None,
            status: Status::Waiting,
            host_prompt: String::new(),
            guest_prompt: String::new(),
            blending_strategy: Strategy::Fusion,
            prompt_weights: [0.5, 0.5],
            image_id: None,
            is_preview: false,
            host_approved: false,
            guest_approved: false,
            mint_transaction_hash: None,
        }
    }

    pub(crate) fn join(&mut self, guest: Address) -> Result<(), Error> {
        if self.status != Status::Waiting || guest == self.host {
            return Err(Error::Conflict);
        }
        self.guest = Some(guest);
        self.status = Status::Prompting;
        Ok(())
    }

    pub fn blended_prompt(&self) -> Option<String> {
        Blend {
            prompts: [self.host_prompt.clone(), self.guest_prompt.clone()],
            strategy: self.blending_strategy,
            weights: Some(self.prompt_weights),
        }
        .render()
    }

    pub(crate) fn apply(&mut self, role: Role, action: Action) -> Result<(), Error> {
        use Status::*;
        match (self.status, action) {
            (Waiting | Prompting, Action::Prompt { prompt }) => {
                if !prompt.is_empty() && !valid_prompt(&prompt) {
                    return Err(Error::Invalid);
                }
                match role {
                    Role::Host => self.host_prompt = prompt,
                    Role::Guest => self.guest_prompt = prompt,
                }
            }
            (Waiting | Prompting, Action::Blending { strategy, weights }) => {
                if !domain::valid_weights(weights) {
                    return Err(Error::Invalid);
                }
                self.blending_strategy = strategy;
                self.prompt_weights = weights;
            }
            (Prompting, Action::Generate) if self.blended_prompt().is_some() => {
                self.status = Generating
            }
            (Approving, Action::Approval { approved: false }) => {
                self.host_approved = false;
                self.guest_approved = false;
                self.image_id = None;
                self.is_preview = false;
                self.status = Prompting;
            }
            (Approving, Action::Approval { approved: true }) => {
                let vote = match role {
                    Role::Host => &mut self.host_approved,
                    Role::Guest => &mut self.guest_approved,
                };
                if *vote {
                    return Err(Error::Conflict);
                }
                *vote = true;
                if self.host_approved && self.guest_approved {
                    self.status = if self.is_preview { Completed } else { Minting };
                }
            }
            _ => return Err(Error::Conflict),
        }
        Ok(())
    }

    pub(crate) fn finish(&mut self, outcome: Outcome) -> Result<(), Error> {
        match (self.status, outcome) {
            (Status::Generating, Outcome::ImageReady(id)) if !id.is_nil() => {
                self.image_id = Some(id);
                self.status = Status::Approving;
            }
            (Status::Generating, Outcome::GenerationFailed) => self.status = Status::Prompting,
            (Status::Minting, Outcome::MintConfirmed(hash)) if hash != B256::ZERO => {
                self.mint_transaction_hash = Some(hash);
                self.status = Status::Completed;
            }
            _ => return Err(Error::Conflict),
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn preview_never_enters_minting() {
        let mut s = Session::new(Uuid::new_v4(), Address::repeat_byte(1));
        s.join(Address::repeat_byte(2)).unwrap();
        for role in [Role::Host, Role::Guest] {
            s.apply(
                role,
                Action::Prompt {
                    prompt: "test".into(),
                },
            )
            .unwrap();
        }
        s.apply(Role::Host, Action::Generate).unwrap();
        s.finish(Outcome::ImageReady(Uuid::new_v4())).unwrap();
        s.is_preview = true;
        for role in [Role::Host, Role::Guest] {
            s.apply(role, Action::Approval { approved: true }).unwrap();
        }
        assert_eq!(s.status, Status::Completed);
        assert!(
            s.finish(Outcome::MintConfirmed(B256::repeat_byte(1)))
                .is_err()
        );
        assert!(s.mint_transaction_hash.is_none());
    }

    #[test]
    fn wire_rejects_privilege_fields_and_forged_outcomes() {
        for value in [
            r#"{"type":"prompt","prompt":"X","isHost":true}"#,
            r#"{"type":"approval","approved":true,"role":"guest"}"#,
            r#"{"type":"mintConfirmed"}"#,
            r#"{"type":"imageReady"}"#,
        ] {
            assert!(serde_json::from_str::<Action>(value).is_err());
        }
    }
    #[test]
    fn only_valid_transitions_change_the_snapshot() {
        let mut s = Session::new(Uuid::new_v4(), Address::repeat_byte(1));
        assert!(s.join(s.host).is_err());
        assert!(s.apply(Role::Host, Action::Generate).is_err());
        s.join(Address::repeat_byte(2)).unwrap();
        assert!(s.apply(Role::Guest, Action::Generate).is_err());
        assert!(
            s.apply(
                Role::Host,
                Action::Blending {
                    strategy: Strategy::Weighted,
                    weights: [1., 1.]
                }
            )
            .is_err()
        );
        for role in [Role::Host, Role::Guest] {
            s.apply(
                role,
                Action::Prompt {
                    prompt: "sea".into(),
                },
            )
            .unwrap();
        }
        s.apply(Role::Host, Action::Generate).unwrap();
        assert!(
            s.apply(Role::Guest, Action::Approval { approved: true })
                .is_err()
        );
        s.finish(Outcome::GenerationFailed).unwrap();
        assert_eq!(s.status, Status::Prompting);
        assert!(s.finish(Outcome::ImageReady(Uuid::new_v4())).is_err());
    }
}
