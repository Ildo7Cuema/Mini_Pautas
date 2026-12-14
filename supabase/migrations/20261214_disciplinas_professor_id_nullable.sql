-- Allow disciplinas without an assigned teacher so the UI can show
-- "Seleccionar professor..." instead of defaulting to the first list item.
ALTER TABLE public.disciplinas
    ALTER COLUMN professor_id DROP NOT NULL;
