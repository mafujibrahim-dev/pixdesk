CREATE TABLE `rate_limits` (
	`key_name` varchar(80) NOT NULL,
	`count` int NOT NULL,
	`reset_at` datetime(3) NOT NULL,
	CONSTRAINT `rate_limits_key_name` PRIMARY KEY(`key_name`)
);
