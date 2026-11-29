DO $$ BEGIN
  ALTER TABLE public.cards ADD COLUMN IF NOT EXISTS cover_color text;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.cards'::regclass AND conname = 'cards_cover_color_valid') THEN
    ALTER TABLE public.cards ADD CONSTRAINT cards_cover_color_valid
      CHECK (cover_color IS NULL OR (cover_color ~ '^#[0-9a-f]{6}$' AND cover_attachment_id IS NULL));
  END IF;
END $$;
