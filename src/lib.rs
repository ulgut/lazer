use std::vec;

use wasm_bindgen::prelude::*;

mod bots;
use bots::{Bot, Nav};

const DT: f32 = 1. / 60.;
const HEIGHT: f32 = 1.65;
const R: f32 = 0.32;
const MAX: usize = 8;
const MAX_BOTS_PER_TEAM: usize = 8;
const PLAYER_FIELDS: usize = 10;
const WIN: u32 = 10;
const SPRINT: u32 = 64;
const SCOPE: u32 = 128;
const SHOT_COOLDOWN_TICKS: u32 = 15; // 250 ms at 60 Hz.

#[wasm_bindgen]
pub fn shot_cooldown_ticks() -> u32 {
    SHOT_COOLDOWN_TICKS
}

#[derive(Clone, Copy)]
struct Box3 {
    lo: [f32; 3],
    hi: [f32; 3],
    style: u8,
}
impl Box3 {
    fn new(lo: [f32; 3], hi: [f32; 3], style: u8) -> Self {
        Self { lo, hi, style }
    }
    fn ray(self, p: [f32; 3], d: [f32; 3], max: f32) -> Option<f32> {
        let (mut near, mut far) = (0f32, max);
        for i in 0..3 {
            if d[i].abs() < 1e-6 {
                if p[i] < self.lo[i] || p[i] > self.hi[i] {
                    return None;
                }
            } else {
                let a = (self.lo[i] - p[i]) / d[i];
                let b = (self.hi[i] - p[i]) / d[i];
                near = near.max(a.min(b));
                far = far.min(a.max(b));
                if near > far {
                    return None;
                }
            }
        }
        Some(near)
    }
}

fn dojo() -> Vec<Box3> {
    let mut b = vec![
        Box3::new([-24., -0.5, -12.], [24., 0., 12.], 0),
        Box3::new([-24., 0., -12.5], [24., 5., -12.], 1),
        Box3::new([-24., 0., 12.], [24., 5., 12.5], 1),
        Box3::new([-24.5, 0., -12.5], [-24., 5., 12.5], 2),
        Box3::new([24., 0., -12.5], [24.5, 5., 12.5], 3),
        Box3::new([-10., 2.2, -11.], [10., 2.55, -6.5], 4),
        Box3::new([-9., 0., 5.5], [9., 2.8, 7.], 1),
        Box3::new([-15., 0., 6.5], [-11., 2.8, 8.], 1),
        Box3::new([11., 0., 6.5], [15., 2.8, 8.], 1),
        Box3::new([-12., 2.4, 8.], [12., 2.65, 12.], 4),
        Box3::new([-6., 0., -1.2], [-3., 2.25, 2.8], 4),
        Box3::new([3., 0., -3.8], [6., 2.25, 0.2], 4),
        Box3::new([-19., 0., -3.8], [-18., 3.1, 3.8], 2),
        Box3::new([18., 0., -3.8], [19., 3.1, 3.8], 3),
    ];
    for i in 0..10 {
        let x = -17.5 + i as f32 * 0.75;
        let h = (i + 1) as f32 * 0.255;
        b.push(Box3::new([x, 0., -11.], [x + 0.75, h, -6.5], 4));
        b.push(Box3::new([-x - 0.75, 0., -11.], [-x, h, -6.5], 4));
    }
    b
}

fn switchyard() -> Vec<Box3> {
    let mut b = vec![
        Box3::new([-80., -0.5, -52.], [80., 0., 52.], 0),
        Box3::new([-80., 0., -52.5], [80., 7., -52.], 1),
        Box3::new([-80., 0., 52.], [80., 7., 52.5], 1),
        Box3::new([-80.5, 0., -52.5], [-80., 7., 52.5], 2),
        Box3::new([80., 0., -52.5], [80.5, 7., 52.5], 3),
        // The center is a set of pockets, not an open kill lane.
        Box3::new([-4., 0., -4.], [4., 3.8, 4.], 4),
        // Gantry: the deck has its own cover and can be approached from both ends.
        Box3::new([-24., 2.25, -31.], [24., 2.55, -23.], 4),
        Box3::new([-4., 2.55, -31.], [2., 4.85, -27.], 4),
        // Tunnels: stagger openings to give the low lane two ways back into mid.
        Box3::new([-26., 2.6, 24.], [26., 2.9, 34.], 4),
        Box3::new([-26., 0., 24.], [-8., 2.6, 25.5], 1),
        Box3::new([0., 0., 24.], [19., 2.6, 25.5], 1),
        Box3::new([-19., 0., 32.5], [0., 2.6, 34.], 1),
        Box3::new([8., 0., 32.5], [26., 2.6, 34.], 1),
        Box3::new([-5., 0., 29.5], [1., 2.6, 32.5], 4),
        Box3::new([5., 0., 25.5], [10., 2.6, 28.5], 4),
    ];
    // Mirror the west and east entries about x=0 so each team gets the same routes.
    for (lo, hi, style) in [
        ([-71., 0., -13.], [-68., 5.5, 13.], 2), // spawn shield
        ([-76., 0., -21.], [-61., 5., -18.], 1),
        ([-76., 0., 18.], [-61., 5., 21.], 1),
        ([-61., 0., -9.], [-55., 5., 2.], 4), // first courtyard
        ([-54., 0., 7.], [-49., 4.5, 17.], 4),
        ([-53., 0., -52.], [-50., 6.5, -32.], 1), // outer baffles touch perimeter
        ([-46., 0., 32.], [-43., 6.5, 52.], 1),
        ([-38., 0., -44.], [-34., 5., -28.5], 4),
        ([-39., 0., 21.], [-34., 5., 35.], 4),
        ([-23., 0., -52.], [-19., 6., -37.], 1),
        ([-18., 0., 41.], [-14., 6., 52.], 1),
        ([-41., 0., -17.], [-25., 4.3, -14.], 1), // lanes have side entrances
        ([-36., 0., 3.], [-32., 4.8, 16.], 1),
        ([-23., 0., -9.], [-13., 5., 3.], 4),
        ([-26., 0., 10.], [-15., 4.6, 14.], 4),
        ([-15., 0., -20.], [-9., 4.7, -13.], 4),
        ([-17., 0., -27.], [-14., 2.25, -24.], 1), // gantry pillars
    ] {
        b.push(Box3::new(lo, hi, style));
        b.push(Box3::new(
            [-hi[0], lo[1], lo[2]],
            [-lo[0], hi[1], hi[2]],
            if style == 2 { 3 } else { style },
        ));
    }
    for i in 0..10 {
        let x = -31.5 + i as f32 * 0.75;
        let top = (i + 1) as f32 * 0.255;
        b.push(Box3::new([x, 0., -31.], [x + 0.75, top, -23.], 4));
        b.push(Box3::new([-x - 0.75, 0., -31.], [-x, top, -23.], 4));
    }
    b
}

const DOJO_SPAWNS: [[f32; 3]; 12] = [
    [-9., 0., 3.5],
    [8., 0., 3.],
    [15., 0., -6.],
    [12., 0., 9.],
    [-10., 0., -6.],
    [0., 0., -3.],
    [0., 0., 9.3],
    [20., 0., -5.5],
    [9., 0., -4.8],
    [-16., 0., 9.],
    [14., 0., 1.5],
    [-9., 0., -2.8],
];

fn next_random(state: &mut u32) -> u32 {
    *state ^= *state << 13;
    *state ^= *state >> 17;
    *state ^= *state << 5;
    *state
}

#[derive(Clone, Copy, Default)]
struct Input {
    bits: u32,
    yaw: f32,
    pitch: f32,
}
struct Player {
    team: usize,
    pos: [f32; 3],
    vy: f32,
    grounded: bool,
    input: Input,
    last_shot: Option<u32>,
    kills: u32,
    deaths: u32,
    safe: u8,
    lane: usize,
    active: bool,
}
impl Player {
    fn new(team: usize, lane: usize, practice: bool) -> Self {
        let side = if team == 0 { 1. } else { -1. };
        let pos = if practice {
            if team == 0 {
                [-16., 0., 3.5]
            } else {
                DOJO_SPAWNS[lane]
            }
        } else {
            [
                -side * [76., 74., 78.][lane / 4],
                0.,
                [-7., 7., -2.5, 2.5][lane % 4],
            ]
        };
        let yaw = side
            * (std::f32::consts::FRAC_PI_2 + if practice { 0. } else { 0.62 * pos[2].signum() });
        Self {
            team,
            pos,
            vy: 0.,
            grounded: true,
            input: Input {
                yaw,
                ..Input::default()
            },
            last_shot: None,
            kills: 0,
            deaths: 0,
            safe: if practice && team == 1 { 0 } else { 65 },
            lane,
            active: true,
        }
    }
}

// These bounds are exported so the visible armor exactly matches tag detection.
const TAG_ZONES: [[f32; 6]; 2] = [
    [-0.34, 0.77, -0.22, 0.34, 1.25, 0.22],
    [-0.23, 1.25, -0.22, 0.23, 1.69, 0.22],
];
fn tag_boxes([x, y, z]: [f32; 3]) -> impl Iterator<Item = Box3> {
    TAG_ZONES
        .into_iter()
        .map(move |[a, b, c, d, e, f]| Box3::new([x + a, y + b, z + c], [x + d, y + e, z + f], 0))
}

fn overlaps(p: [f32; 3], b: Box3) -> bool {
    p[0] + R > b.lo[0] && p[0] - R < b.hi[0] && p[2] + R > b.lo[2] && p[2] - R < b.hi[2]
}
fn clear(p: [f32; 3], boxes: &[Box3]) -> bool {
    !boxes
        .iter()
        .any(|&b| overlaps(p, b) && p[1] < b.hi[1] - 0.0001 && p[1] + HEIGHT > b.lo[1] + 0.0001)
}
fn motion(p: &mut Player, boxes: &[Box3]) {
    let bits = p.input.bits;
    let f = ((bits & 1 != 0) as i32 - (bits & 2 != 0) as i32) as f32;
    let s = ((bits & 8 != 0) as i32 - (bits & 4 != 0) as i32) as f32;
    let (sn, cs) = p.input.yaw.sin_cos();
    let pace = if bits & SCOPE != 0 {
        3.4
    } else if f > 0. && bits & SPRINT != 0 {
        8.5
    } else {
        5.0
    };
    let speed = pace * DT / (f * f + s * s).sqrt().max(1.);
    for (axis, amount) in [
        (0, (sn * f + cs * s) * speed),
        (2, (-cs * f + sn * s) * speed),
    ] {
        let mut next = p.pos;
        next[axis] += amount;
        if clear(next, boxes) {
            p.pos = next;
        } else if p.grounded {
            let mut step = next[1];
            for &b in boxes {
                if overlaps(next, b) && b.hi[1] <= next[1] + 0.28 {
                    step = step.max(b.hi[1]);
                }
            }
            next[1] = step;
            if clear(next, boxes) {
                p.pos = next;
            }
        }
    }
    if p.grounded && bits & 16 != 0 {
        p.vy = 5.4;
    }
    p.vy -= 17. * DT;
    let old = p.pos[1];
    let mut y = old + p.vy * DT;
    p.grounded = false;
    for &b in boxes {
        if !overlaps(p.pos, b) {
            continue;
        }
        if p.vy <= 0. && old >= b.hi[1] - 0.0001 && y <= b.hi[1] {
            y = b.hi[1];
            p.grounded = true;
        } else if p.vy > 0. && old + HEIGHT <= b.lo[1] && y + HEIGHT > b.lo[1] {
            y = b.lo[1] - HEIGHT;
        }
    }
    if p.grounded || (p.vy > 0. && y < old + p.vy * DT) {
        p.vy = 0.;
    }
    p.pos[1] = y;
}

#[wasm_bindgen]
pub struct Game {
    boxes: Vec<Box3>,
    players: Vec<Player>,
    human_slots: usize,
    score: [u32; 2],
    tick: u32,
    practice: bool,
    beams: Vec<[f32; 8]>,
    tags: Vec<u32>,
    winner: i32,
    bots: Vec<Bot>,
    nav: Option<Nav>,
    rng: u32,
}
impl Game {
    fn random_dojo_respawn(&mut self, id: usize) -> usize {
        let previous = self.players[id].lane;
        let mut fallback = [0; DOJO_SPAWNS.len()];
        let mut preferred = [0; DOJO_SPAWNS.len()];
        let (mut count, mut far_count) = (0, 0);
        for (lane, &[x, _, z]) in DOJO_SPAWNS.iter().enumerate() {
            if lane == previous
                || self
                    .players
                    .iter()
                    .enumerate()
                    .any(|(i, p)| i != id && p.active && p.team == 1 && p.lane == lane)
            {
                continue;
            }
            fallback[count] = lane;
            count += 1;
            if self.players.iter().enumerate().all(|(i, p)| {
                i == id || !p.active || (x - p.pos[0]).powi(2) + (z - p.pos[2]).powi(2) >= 9.
            }) {
                preferred[far_count] = lane;
                far_count += 1;
            }
        }
        let roll = next_random(&mut self.rng) as usize;
        if far_count > 0 {
            preferred[roll % far_count]
        } else {
            fallback[roll % count]
        }
    }
}
#[wasm_bindgen]
impl Game {
    #[wasm_bindgen(constructor)]
    pub fn new(count: usize, seed: u32, practice: bool) -> Self {
        // In the Dojo, count is the number of opponents; elsewhere it counts humans.
        let human_slots = if practice { 1 } else { count.clamp(1, MAX) };
        let mut rng = seed.max(1);
        let mut dojo_lanes: [usize; DOJO_SPAWNS.len()] = std::array::from_fn(|i| i);
        let teams = if practice {
            for i in (1..dojo_lanes.len()).rev() {
                dojo_lanes.swap(i, next_random(&mut rng) as usize % (i + 1));
            }
            let mut teams = vec![1; 1 + count.min(MAX_BOTS_PER_TEAM)];
            teams[0] = 0;
            teams
        } else {
            let mut ids: Vec<_> = (0..human_slots).collect();
            for i in (1..human_slots).rev() {
                let j = next_random(&mut rng) as usize % (i + 1);
                ids.swap(i, j);
            }
            let cut = human_slots / 2 + (human_slots % 2) * (next_random(&mut rng) as usize & 1);
            let mut teams = vec![0; human_slots];
            for &id in &ids[cut..] {
                teams[id] = 1;
            }
            teams
        };
        let mut lanes = [0; 2];
        let players: Vec<_> = teams
            .into_iter()
            .map(|t| {
                let lane = if practice && t == 1 {
                    dojo_lanes[lanes[t]]
                } else {
                    lanes[t]
                };
                let p = Player::new(t, lane, practice);
                lanes[t] += 1;
                p
            })
            .collect();
        let boxes = if practice { dojo() } else { switchyard() };
        let bots: Vec<_> = (human_slots..players.len())
            .map(|id| Bot::new(id, next_random(&mut rng)))
            .collect();
        let nav = (!bots.is_empty()).then(|| Nav::new(&boxes));
        Self {
            boxes,
            players,
            human_slots,
            score: [0; 2],
            tick: 0,
            practice,
            beams: Vec::new(),
            tags: Vec::new(),
            winner: -1,
            bots,
            nav,
            rng,
        }
    }
    pub fn add_bots(&mut self, count: usize) {
        let count = count.min(MAX_BOTS_PER_TEAM);
        if self.practice || self.tick != 0 || !self.bots.is_empty() || count == 0 {
            return;
        }
        for team in 0..2 {
            let first_lane = self.players.iter().filter(|p| p.team == team).count();
            for i in 0..count {
                self.bots
                    .push(Bot::new(self.players.len(), next_random(&mut self.rng)));
                self.players.push(Player::new(team, first_lane + i, false));
            }
        }
        self.nav = Some(Nav::new(&self.boxes));
    }
    pub fn remove_player(&mut self, id: usize) -> usize {
        if id < self.human_slots {
            self.players[id].active = false;
            self.players[id].input.bits = 0;
        }
        self.players[..self.human_slots]
            .iter()
            .filter(|p| p.active)
            .count()
    }
    pub fn hitboxes(&self) -> Vec<f32> {
        TAG_ZONES.into_iter().flatten().collect()
    }
    pub fn geometry(&self) -> Vec<f32> {
        self.boxes
            .iter()
            .flat_map(|b| {
                [
                    b.lo[0],
                    b.lo[1],
                    b.lo[2],
                    b.hi[0],
                    b.hi[1],
                    b.hi[2],
                    b.style as f32,
                ]
            })
            .collect()
    }
    pub fn input(&mut self, id: usize, bits: u32, yaw: f32, pitch: f32) {
        if let Some(p) = self.players.get_mut(id) {
            if p.active && yaw.is_finite() && pitch.is_finite() {
                p.input = Input {
                    bits: bits & 255,
                    yaw: yaw.rem_euclid(std::f32::consts::TAU),
                    pitch: pitch.clamp(-1.5, 1.5),
                };
            }
        }
    }
    pub fn step(&mut self) {
        self.tick += 1;
        self.beams.retain(|b| b[7] + 9. > self.tick as f32);
        if self.winner >= 0 {
            return;
        }
        if let Some(nav) = &mut self.nav {
            for bot in &mut self.bots {
                let input = bot.think(self.tick, &self.players, &self.boxes, nav);
                self.players[bot.id].input = input;
            }
        }
        for p in self.players.iter_mut().filter(|p| p.active) {
            p.safe = p.safe.saturating_sub(1);
            motion(p, &self.boxes);
        }
        for i in 0..self.players.len() {
            let p = &mut self.players[i];
            if !p.active
                || p.input.bits & 32 == 0
                || p.last_shot
                    .is_some_and(|tick| self.tick - tick < SHOT_COOLDOWN_TICKS)
            {
                continue;
            }
            p.last_shot = Some(self.tick);
            let team = p.team;
            let mut origin = p.pos;
            origin[1] += 1.5;
            let (sy, cy) = p.input.yaw.sin_cos();
            let (sp, cp) = p.input.pitch.sin_cos();
            let d = [sy * cp, sp, -cy * cp];
            let mut range = 80.;
            for &b in &self.boxes {
                if let Some(t) = b.ray(origin, d, range) {
                    range = t;
                }
            }
            let mut hit = None;
            for (id, q) in self.players.iter().enumerate() {
                if !q.active || q.team == team || q.safe != 0 {
                    continue;
                }
                let [x, y, z] = q.pos;
                for bounds in tag_boxes([x, y, z]) {
                    if let Some(t) = bounds.ray(origin, d, range) {
                        if t < range {
                            range = t;
                            hit = Some(id);
                        }
                    }
                }
            }
            self.beams.push([
                origin[0],
                origin[1],
                origin[2],
                origin[0] + d[0] * range,
                origin[1] + d[1] * range,
                origin[2] + d[2] * range,
                team as f32,
                self.tick as f32,
            ]);
            if let Some(id) = hit {
                self.score[team] += 1;
                self.players[i].kills += 1;
                self.tags.extend([i as u32, id as u32]);
                let lane = if self.practice && self.players[id].team == 1 {
                    self.random_dojo_respawn(id)
                } else {
                    self.players[id].lane
                };
                let q = &mut self.players[id];
                let view = q.input;
                let (last_shot, kills, deaths) = (q.last_shot, q.kills, q.deaths + 1);
                *q = Player::new(q.team, lane, self.practice);
                (q.last_shot, q.kills, q.deaths) = (last_shot, kills, deaths);
                q.input.yaw = view.yaw;
                q.input.pitch = view.pitch;
                if !self.practice && self.score[team] >= WIN {
                    self.winner = team as i32;
                    break;
                }
            }
        }
    }
    pub fn take_tags(&mut self) -> Vec<u32> {
        std::mem::take(&mut self.tags)
    }
    pub fn snapshot(&self) -> Vec<f32> {
        let mut v =
            Vec::with_capacity(5 + PLAYER_FIELDS * self.players.len() + 8 * self.beams.len());
        v.extend([
            self.tick as f32,
            self.score[0] as f32,
            self.score[1] as f32,
            self.winner as f32,
            self.players.len() as f32,
        ]);
        for p in &self.players {
            v.extend([
                p.pos[0],
                p.pos[1],
                p.pos[2],
                p.input.yaw,
                p.input.pitch,
                p.team as f32,
                p.last_shot.map_or(-1., |tick| tick as f32),
                p.kills as f32,
                p.deaths as f32,
                u8::from(p.active) as f32,
            ]);
        }
        for b in &self.beams {
            v.extend(b);
        }
        v
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn bots_are_balanced_and_can_leave_spawn() {
        let mut g = Game::new(8, 27, false);
        g.add_bots(8);
        assert_eq!(g.players.len(), 24);
        for team in 0..2 {
            assert_eq!(g.players[8..].iter().filter(|p| p.team == team).count(), 8);
        }
        let spawn = g.players[8].pos;
        for _ in 0..220 {
            g.step();
        }
        assert!((g.players[8].pos[0] - spawn[0]).abs() > 10.);
    }
    #[test]
    fn bots_hit_and_miss_even_at_close_range() {
        let mut g = Game::new(1, 17, true);
        let mut shots = 0;
        for _ in 0..1800 {
            g.players[0].pos = [-11.5, 0., 3.5];
            g.players[0].safe = 0;
            g.players[1].pos = DOJO_SPAWNS[0];
            let last = g.players[1].last_shot;
            g.step();
            shots += u32::from(g.players[1].last_shot != last);
        }
        assert!(shots > 40);
        assert!(g.score[1] > shots / 4);
        assert!(g.score[1] < shots * 9 / 10);
    }
    #[test]
    fn bots_aim_and_fire_at_visible_enemies() {
        let mut g = Game::new(1, 27, false);
        g.add_bots(1);
        g.players[1].pos = [-11., 0., 7.];
        g.players[2].pos = [-6., 0., 7.];
        for p in &mut g.players {
            p.safe = 0;
        }
        for _ in 0..120 {
            g.step();
        }
        assert!(g.players[1..].iter().any(|p| p.last_shot.is_some()));
        assert!(g.score.iter().sum::<u32>() > 0);
    }
    #[test]
    fn disconnect_preserves_ids_and_only_counts_humans() {
        let mut g = Game::new(3, 7, false);
        g.add_bots(1);
        assert_eq!(g.remove_player(1), 2);
        g.input(1, 32, 0., 0.);
        g.step();
        assert!(g.players[1].last_shot.is_none());
        assert_eq!(g.snapshot()[5 + PLAYER_FIELDS + 9], 0.);
        assert!(g.players[2].active);
        assert_eq!(g.remove_player(2), 1);
        assert!(g.players[3..].iter().all(|p| p.active));
    }
    #[test]
    fn teams_balanced() {
        for n in 1..=MAX {
            let mut counts = std::collections::BTreeSet::new();
            for seed in 1..100 {
                counts.insert(
                    Game::new(n, seed, false)
                        .players
                        .iter()
                        .filter(|p| p.team == 0)
                        .count(),
                );
            }
            assert_eq!(
                counts.into_iter().collect::<Vec<_>>(),
                if n % 2 == 0 {
                    vec![n / 2]
                } else {
                    vec![n / 2, n / 2 + 1]
                }
            );
        }
    }
    #[test]
    fn dojo_can_spawn_zero_to_eight_active_opponents() {
        for count in [0, 1, 3, 8, 42] {
            let g = Game::new(count, 1, true);
            assert_eq!(g.human_slots, 1);
            assert_eq!(g.players[0].team, 0);
            assert_eq!(g.bots.len(), count.min(8));
            assert!(g.players[1..]
                .iter()
                .all(|p| p.team == 1 && clear(p.pos, &g.boxes)));
        }
        let mut g = Game::new(1, 1, true);
        g.players[1] = Player::new(1, 0, true);
        for _ in 0..180 {
            g.step();
        }
        assert!(g.players[1].last_shot.is_some());
        assert!(g.score[1] > 0);
        assert_eq!(g.players[0].pos, Player::new(0, 0, true).pos);
    }
    #[test]
    fn dojo_randomizes_distinct_initial_spawns() {
        use std::collections::BTreeSet;
        let boxes = dojo();
        assert!(DOJO_SPAWNS.iter().all(|&pos| clear(pos, &boxes)));
        let initial: BTreeSet<_> = (1..=12)
            .map(|seed| {
                let g = Game::new(8, seed, true);
                assert_eq!(
                    g.players[1..]
                        .iter()
                        .map(|p| p.lane)
                        .collect::<BTreeSet<_>>()
                        .len(),
                    8
                );
                g.players[1].lane
            })
            .collect();
        assert!(initial.len() > 1);
    }
    #[test]
    fn dojo_keeps_going_past_the_multiplayer_score_limit() {
        let mut g = Game::new(1, 1, true);
        g.players[1] = Player::new(1, 0, true);
        g.score[0] = WIN;
        g.input(0, 32, std::f32::consts::FRAC_PI_2, 0.);
        g.step();
        assert_eq!(g.score[0], WIN + 1);
        assert_eq!(g.winner, -1);
    }
    #[test]
    fn first_practice_tag() {
        let mut g = Game::new(1, 1, true);
        g.players[1] = Player::new(1, 0, true);
        g.input(0, 32, std::f32::consts::FRAC_PI_2, 0.);
        g.step();
        assert_eq!(g.score, [1, 0]);
        assert_eq!(g.players[1].safe, 0);
        assert_ne!(g.players[1].pos, DOJO_SPAWNS[0]);
        let snapshot = g.snapshot();
        assert_eq!(&snapshot[12..14], &[1., 0.]);
        assert_eq!(&snapshot[22..24], &[0., 1.]);
        assert_eq!(g.take_tags(), [0, 1]);
        assert!(g.take_tags().is_empty());
    }
    #[test]
    fn cover_blocks_a_tag() {
        let mut g = Game::new(2, 1, true);
        g.players[0].pos = [-10., 0., 1.];
        g.players[1].pos = [0., 0., 1.];
        g.players[1].safe = 0;
        g.input(0, 32, std::f32::consts::FRAC_PI_2, 0.);
        g.step();
        assert_eq!(g.score, [0, 0]);
    }
    #[test]
    fn friendly_fire_does_not_tag_or_respawn_teammates() {
        let mut g = Game::new(2, 1, true);
        g.players[1].team = 0;
        g.players[1].safe = 0;
        let original = g.players[1].pos;
        g.input(0, 32, std::f32::consts::FRAC_PI_2, 0.);
        g.step();
        assert_eq!(g.score, [0, 0]);
        assert_eq!(g.players[1].pos, original);
        assert!(g.take_tags().is_empty());
    }
    #[test]
    fn torso_scores_but_legs_do_not() {
        for (height, expected) in [(1.0_f32, 1), (0.42, 0)] {
            let mut g = Game::new(1, 1, true);
            g.players[1] = Player::new(1, 0, true);
            g.input(
                0,
                32,
                std::f32::consts::FRAC_PI_2,
                ((height - 1.5) / 7.).atan(),
            );
            g.step();
            assert_eq!(g.score, [expected, 0]);
        }
    }
    #[test]
    fn sprint_is_forward_only_and_scope_overrides_it() {
        for (bits, expected_x, expected_z) in [
            (1, 0., -5.),
            (1 | SPRINT, 0., -8.5),
            (1 | SPRINT | SCOPE, 0., -3.4),
            (8 | SPRINT, 5., 0.),
            (2 | SPRINT, 0., 5.),
        ] {
            let mut p = Player::new(0, 0, true);
            p.pos = [0., 0., 0.];
            p.input = Input {
                bits,
                ..Input::default()
            };
            let floor = [dojo()[0]];
            for _ in 0..60 {
                motion(&mut p, &floor);
            }
            assert!((p.pos[0] - expected_x).abs() < 0.001);
            assert!((p.pos[2] - expected_z).abs() < 0.001);
        }
    }
    #[test]
    fn weapon_fires_at_most_once_every_250_ms() {
        let mut g = Game::new(2, 1, true);
        g.input(0, 32, 0., 0.);
        g.step();
        assert_eq!(g.snapshot()[11], 1.);
        for _ in 0..14 {
            g.step();
        }
        assert_eq!(g.snapshot()[11], 1.);
        g.step();
        assert_eq!(g.snapshot()[11], 16.);
    }
    #[test]
    fn tagged_player_returns_to_their_assigned_spawn() {
        let mut g = Game::new(2, 7, false);
        let starting_place = g.players[1].pos;
        g.players[0].pos = [-11., 0., 7.];
        g.players[1].pos = [-6., 0., 7.];
        g.players[1].safe = 0;
        g.input(0, 32, std::f32::consts::FRAC_PI_2, 0.);
        g.step();
        assert_eq!(g.players[1].deaths, 1);
        assert_eq!(g.players[1].pos, starting_place);
    }
    #[test]
    fn switchyard_spawns_are_sheltered_and_routes_connect() {
        use std::collections::{HashSet, VecDeque};
        let boxes = switchyard();
        for lane in 0..4 {
            let [x, _, z] = Player::new(0, lane, false).pos;
            assert!(clear([x, 0., z], &boxes));
            for other in 0..4 {
                let [u, _, v] = Player::new(1, other, false).pos;
                assert!(boxes
                    .iter()
                    .any(|b| b.ray([x, 1.5, z], [u - x, 0., v - z], 1.).is_some()));
            }
        }
        let mut seen = HashSet::from([(-76, -7)]);
        let mut queue = VecDeque::from([(-76, -7)]);
        while let Some((x, z)) = queue.pop_front() {
            for (dx, dz) in [(1, 0), (-1, 0), (0, 1), (0, -1)] {
                let (u, v) = (x + dx, z + dz);
                if (-79..=79).contains(&u)
                    && (-51..=51).contains(&v)
                    && clear([u as f32, 0., v as f32], &boxes)
                    && seen.insert((u, v))
                {
                    queue.push_back((u, v));
                }
            }
        }
        for waypoint in [(76, 7), (0, 8), (0, -35), (0, 28)] {
            assert!(
                seen.contains(&waypoint),
                "unreachable waypoint: {waypoint:?}"
            );
        }
    }
    #[test]
    fn stairs_are_walkable() {
        let mut g = Game::new(0, 1, true);
        g.players[0].pos = [-18., 0., -8.];
        g.input(0, 1, std::f32::consts::FRAC_PI_2, 0.);
        for _ in 0..110 {
            g.step();
        }
        assert!((g.players[0].pos[1] - 2.55).abs() < 0.01);
    }
}
