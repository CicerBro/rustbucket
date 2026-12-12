use std::sync::{Arc, Mutex};

#[derive(Default, Clone)]
pub struct Queries(Arc<Mutex<Vec<String>>>);

impl Queries {
    pub fn listen() -> Self {
        let log = Self::default();
        let queries = log.clone();
        laravel::db::listen(move |query| {
            let sql = query.sql.to_ascii_lowercase().replace(['`', '"'], "");
            queries.0.lock().unwrap().push(sql);
        });
        log
    }

    pub fn take(&self) -> Vec<String> {
        std::mem::take(&mut *self.0.lock().unwrap())
    }
}
