-- Células de horário trancadas: preservadas na regeneração automática
ALTER TABLE horario_slots
    ADD COLUMN IF NOT EXISTS trancado BOOLEAN NOT NULL DEFAULT false;

COMMENT ON COLUMN horario_slots.trancado IS 'Se true, a célula não é alterada/apagada na regeneração automática';
