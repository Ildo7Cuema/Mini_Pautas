-- =============================================================================
-- Notificar docentes afectados quando um horário passa a PUBLICADO.
-- Espelha o padrão de concursos/circulares (notify on publish).
-- Push Web é despachado automaticamente pelo trigger em notificacoes.
-- =============================================================================

CREATE OR REPLACE FUNCTION notify_professores_horario_publicado()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    prof_record RECORD;
    v_contexto TEXT;
    v_mensagem TEXT;
    v_notificados INTEGER := 0;
    v_tempos INTEGER;
BEGIN
    IF NEW.estado = 'PUBLICADO'
       AND (OLD.estado IS DISTINCT FROM 'PUBLICADO') THEN

        SELECT COALESCE(
            CASE
                WHEN NEW.ambito = 'MED' THEN (SELECT t.nome FROM turmas t WHERE t.id = NEW.turma_id)
                WHEN NEW.ambito = 'HE' THEN (SELECT p.nome FROM he_pacotes p WHERE p.id = NEW.pacote_id)
                ELSE NULL
            END,
            'Horário'
        ) INTO v_contexto;

        FOR prof_record IN
            SELECT
                p.user_id,
                COUNT(s.id)::INTEGER AS tempos
            FROM horario_slots s
            JOIN professores p ON p.id = s.professor_id
            WHERE s.grelha_id = NEW.id
              AND p.user_id IS NOT NULL
              AND COALESCE(p.ativo, true) = true
            GROUP BY p.user_id
        LOOP
            v_tempos := prof_record.tempos;
            v_mensagem := format(
                'Foi publicado o horário de %s (ano lectivo %s, %s.º período, turno %s). Tem %s tempo(s) lectivo(s) atribuído(s). Consulte o seu horário na área Horários.',
                v_contexto,
                NEW.ano_lectivo,
                NEW.periodo,
                NEW.turno,
                v_tempos
            );

            INSERT INTO notificacoes (
                destinatario_id,
                tipo,
                titulo,
                mensagem,
                link,
                dados_adicionais
            ) VALUES (
                prof_record.user_id,
                'horario_publicado',
                'Horário publicado',
                v_mensagem,
                'horarios',
                jsonb_build_object(
                    'grelha_id', NEW.id,
                    'escola_id', NEW.escola_id,
                    'ano_lectivo', NEW.ano_lectivo,
                    'periodo', NEW.periodo,
                    'turno', NEW.turno,
                    'ambito', NEW.ambito,
                    'turma_id', NEW.turma_id,
                    'pacote_id', NEW.pacote_id,
                    'contexto', v_contexto,
                    'tempos', v_tempos
                )
            );
            v_notificados := v_notificados + 1;
        END LOOP;

        RAISE NOTICE 'Notified % professores about horario grelha %', v_notificados, NEW.id;
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trigger_notify_horario_publicado ON horario_grelhas;
CREATE TRIGGER trigger_notify_horario_publicado
    AFTER UPDATE OF estado ON horario_grelhas
    FOR EACH ROW
    EXECUTE FUNCTION notify_professores_horario_publicado();

-- INSERT directo já como PUBLICADO (raro; o fluxo actual cria em RASCUNHO)
CREATE OR REPLACE FUNCTION notify_professores_horario_publicado_insert()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    prof_record RECORD;
    v_contexto TEXT;
    v_mensagem TEXT;
    v_notificados INTEGER := 0;
    v_tempos INTEGER;
BEGIN
    IF NEW.estado = 'PUBLICADO' THEN
        SELECT COALESCE(
            CASE
                WHEN NEW.ambito = 'MED' THEN (SELECT t.nome FROM turmas t WHERE t.id = NEW.turma_id)
                WHEN NEW.ambito = 'HE' THEN (SELECT p.nome FROM he_pacotes p WHERE p.id = NEW.pacote_id)
                ELSE NULL
            END,
            'Horário'
        ) INTO v_contexto;

        FOR prof_record IN
            SELECT
                p.user_id,
                COUNT(s.id)::INTEGER AS tempos
            FROM horario_slots s
            JOIN professores p ON p.id = s.professor_id
            WHERE s.grelha_id = NEW.id
              AND p.user_id IS NOT NULL
              AND COALESCE(p.ativo, true) = true
            GROUP BY p.user_id
        LOOP
            v_tempos := prof_record.tempos;
            v_mensagem := format(
                'Foi publicado o horário de %s (ano lectivo %s, %s.º período, turno %s). Tem %s tempo(s) lectivo(s) atribuído(s). Consulte o seu horário na área Horários.',
                v_contexto,
                NEW.ano_lectivo,
                NEW.periodo,
                NEW.turno,
                v_tempos
            );

            INSERT INTO notificacoes (
                destinatario_id,
                tipo,
                titulo,
                mensagem,
                link,
                dados_adicionais
            ) VALUES (
                prof_record.user_id,
                'horario_publicado',
                'Horário publicado',
                v_mensagem,
                'horarios',
                jsonb_build_object(
                    'grelha_id', NEW.id,
                    'escola_id', NEW.escola_id,
                    'ano_lectivo', NEW.ano_lectivo,
                    'periodo', NEW.periodo,
                    'turno', NEW.turno,
                    'ambito', NEW.ambito,
                    'turma_id', NEW.turma_id,
                    'pacote_id', NEW.pacote_id,
                    'contexto', v_contexto,
                    'tempos', v_tempos
                )
            );
            v_notificados := v_notificados + 1;
        END LOOP;

        RAISE NOTICE 'Notified % professores about new horario grelha %', v_notificados, NEW.id;
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trigger_notify_horario_publicado_insert ON horario_grelhas;
CREATE TRIGGER trigger_notify_horario_publicado_insert
    AFTER INSERT ON horario_grelhas
    FOR EACH ROW
    EXECUTE FUNCTION notify_professores_horario_publicado_insert();
