import {DatabaseSync} from 'node:sqlite';
import assert from 'node:assert/strict';
const db=new DatabaseSync(':memory:');db.exec('CREATE VIRTUAL TABLE probe USING fts5(body)');db.prepare('INSERT INTO probe VALUES(?)').run('AI Chatroom');assert.equal(db.prepare("SELECT count(*) AS n FROM probe WHERE probe MATCH 'Chatroom'").get().n,1);db.close();console.log('PASS Node '+process.version+' built-in SQLite / FTS5. Windows runtime must run this same probe.');
