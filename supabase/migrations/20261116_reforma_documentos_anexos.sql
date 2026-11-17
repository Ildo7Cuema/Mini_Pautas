-- Anexos do processo de reforma (BI, IBAN, habilitações, etc.)
-- Minutas imprimíveis ficam no frontend; estes ficheiros são upload do utilizário.

CREATE TABLE IF NOT EXISTS public.reforma_anexos (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    candidato_fonte text NOT NULL
        CHECK (candidato_fonte IN (
            'professor',
            'funcionario_escola',
            'pessoal_municipal',
            'pessoal_provincial'
        )),
    candidato_id uuid NOT NULL,
    doc_tipo text NOT NULL,
    nome_ficheiro text NOT NULL,
    mime_type text,
    tamanho_bytes bigint,
    storage_path text NOT NULL,
    public_url text,
    uploaded_by uuid REFERENCES auth.users (id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT reforma_anexos_unique_doc
        UNIQUE (candidato_fonte, candidato_id, doc_tipo)
);

CREATE INDEX IF NOT EXISTS idx_reforma_anexos_candidato
    ON public.reforma_anexos (candidato_fonte, candidato_id);

COMMENT ON TABLE public.reforma_anexos IS
    'Anexos do processo de reforma (BI, IBAN, etc.) — upload pelo utilizário; não gerados pelo sistema.';

ALTER TABLE public.reforma_anexos ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "reforma_anexos_select_authenticated" ON public.reforma_anexos;
CREATE POLICY "reforma_anexos_select_authenticated"
ON public.reforma_anexos FOR SELECT
TO authenticated
USING (true);

DROP POLICY IF EXISTS "reforma_anexos_insert_authenticated" ON public.reforma_anexos;
CREATE POLICY "reforma_anexos_insert_authenticated"
ON public.reforma_anexos FOR INSERT
TO authenticated
WITH CHECK (uploaded_by = auth.uid());

DROP POLICY IF EXISTS "reforma_anexos_update_authenticated" ON public.reforma_anexos;
CREATE POLICY "reforma_anexos_update_authenticated"
ON public.reforma_anexos FOR UPDATE
TO authenticated
USING (true)
WITH CHECK (uploaded_by = auth.uid());

DROP POLICY IF EXISTS "reforma_anexos_delete_authenticated" ON public.reforma_anexos;
CREATE POLICY "reforma_anexos_delete_authenticated"
ON public.reforma_anexos FOR DELETE
TO authenticated
USING (uploaded_by = auth.uid() OR auth.uid() IS NOT NULL);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.reforma_anexos TO authenticated;

-- Storage bucket (privado; leitura via signed URL ou policy authenticated)
INSERT INTO storage.buckets (id, name, public)
VALUES ('reforma-documentos', 'reforma-documentos', false)
ON CONFLICT (id) DO UPDATE SET public = false;

DROP POLICY IF EXISTS "reforma_docs_select_authenticated" ON storage.objects;
CREATE POLICY "reforma_docs_select_authenticated"
ON storage.objects FOR SELECT
TO authenticated
USING (bucket_id = 'reforma-documentos');

DROP POLICY IF EXISTS "reforma_docs_insert_authenticated" ON storage.objects;
CREATE POLICY "reforma_docs_insert_authenticated"
ON storage.objects FOR INSERT
TO authenticated
WITH CHECK (bucket_id = 'reforma-documentos');

DROP POLICY IF EXISTS "reforma_docs_update_authenticated" ON storage.objects;
CREATE POLICY "reforma_docs_update_authenticated"
ON storage.objects FOR UPDATE
TO authenticated
USING (bucket_id = 'reforma-documentos')
WITH CHECK (bucket_id = 'reforma-documentos');

DROP POLICY IF EXISTS "reforma_docs_delete_authenticated" ON storage.objects;
CREATE POLICY "reforma_docs_delete_authenticated"
ON storage.objects FOR DELETE
TO authenticated
USING (bucket_id = 'reforma-documentos');
