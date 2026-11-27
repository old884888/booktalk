-- 002 思考模式：auto / off / low / medium / high
ALTER TABLE providers ADD COLUMN thinking TEXT NOT NULL DEFAULT 'auto';
