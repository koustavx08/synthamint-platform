use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

#[derive(Debug, Default, Copy, Clone, Serialize, Deserialize, ToSchema, PartialEq)]
#[serde(rename_all = "kebab-case")]
pub enum Strategy {
    Merge,
    #[default]
    Fusion,
    StyleTransfer,
    Weighted,
}

#[derive(Deserialize, Serialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct Blend {
    pub prompts: [String; 2],
    #[serde(default)]
    pub strategy: Strategy,
    pub weights: Option<[f64; 2]>,
}

pub fn valid_prompt(s: &str) -> bool {
    !s.trim().is_empty() && s.len() <= 4096 && !s.contains('\0')
}

pub fn valid_weights([x, y]: [f64; 2]) -> bool {
    (0.0..=1.0).contains(&x) && (0.0..=1.0).contains(&y) && (x + y - 1.0).abs() <= 1e-6
}

impl Blend {
    pub fn render(&self) -> Option<String> {
        let [a, b] = &self.prompts;
        if !valid_prompt(a) || !valid_prompt(b) {
            return None;
        }
        if let Some(weights) = self.weights
            && !valid_weights(weights)
        {
            return None;
        }
        Some(match (self.strategy, self.weights) {
            (Strategy::Merge, _) => format!("{a}, combined with {b}"),
            (Strategy::StyleTransfer, _) => format!(
                "{a} rendered in the artistic style of: {b}, professional artwork, detailed, vibrant"
            ),
            (Strategy::Weighted, Some([x, y])) => format!("{} {}", weighted(a, x), weighted(b, y)),
            _ => format!(
                "A masterful fusion of ({a}) seamlessly blended with ({b}), creating a harmonious artistic synthesis that combines the best elements of both visions, professional digital art, highly detailed, cinematic lighting"
            ),
        })
    }
}

fn weighted(p: &str, w: f64) -> String {
    if w > 0.7 {
        format!("(({p}))")
    } else if w > 0.5 {
        format!("({p})")
    } else if w > 0.3 {
        p.to_owned()
    } else {
        format!("[{p}]")
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn thresholds() {
        for (weight, expected) in [(0.3, "[x]"), (0.5, "x"), (0.7, "(x)"), (0.71, "((x))")] {
            assert_eq!(weighted("x", weight), expected);
        }
    }
    #[test]
    fn invalid() {
        let mut b = Blend {
            prompts: ["x".into(), "y".into()],
            strategy: Strategy::Weighted,
            weights: Some([0.6, 0.6]),
        };
        assert!(b.render().is_none());
        b.weights = None;
        assert!(b.render().unwrap().starts_with("A masterful fusion"));
        b.prompts[0] = " ".into();
        assert!(b.render().is_none());
    }
}
