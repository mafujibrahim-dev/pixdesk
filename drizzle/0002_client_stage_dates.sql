-- won_at / lost_at follow the stage (for "average time to close"), on every write path:
-- forms, API, import, restore. Same rule as the Postgres trigger it replaces.
CREATE TRIGGER clients_stage_dates_insert BEFORE INSERT ON clients FOR EACH ROW
BEGIN
  IF NEW.stage = 'won' THEN SET NEW.won_at = COALESCE(NEW.won_at, NOW(3)); END IF;
  IF NEW.stage = 'lost' THEN SET NEW.lost_at = COALESCE(NEW.lost_at, NOW(3)); END IF;
END;
--> statement-breakpoint
CREATE TRIGGER clients_stage_dates_update BEFORE UPDATE ON clients FOR EACH ROW
BEGIN
  IF NEW.stage = 'won' AND NOT (OLD.stage <=> 'won') THEN SET NEW.won_at = COALESCE(NEW.won_at, NOW(3)); END IF;
  IF NEW.stage = 'lost' AND NOT (OLD.stage <=> 'lost') THEN SET NEW.lost_at = COALESCE(NEW.lost_at, NOW(3)); END IF;
  IF NEW.stage <> 'won' AND OLD.stage = 'won' THEN SET NEW.won_at = NULL; END IF;
  IF NEW.stage <> 'lost' AND OLD.stage = 'lost' THEN SET NEW.lost_at = NULL; END IF;
END;
