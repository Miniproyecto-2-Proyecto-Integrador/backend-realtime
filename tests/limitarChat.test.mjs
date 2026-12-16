import test from 'node:test';
import assert from 'node:assert/strict';
import {crearLimiteChat} from '../dist/Salas/limitarChat.js';
test('el límite pertenece al UID y se libera al vencer',()=>{let tiempo=0;const permitir=crearLimiteChat(2,100,()=>tiempo);assert.equal(permitir('ana'),true);assert.equal(permitir('ana'),true);assert.equal(permitir('ana'),false);assert.equal(permitir('luis'),true);tiempo=100;assert.equal(permitir('ana'),true);});
