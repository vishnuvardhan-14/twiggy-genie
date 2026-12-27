-- Twiggy Genie PostgreSQL schema
-- Execute only in an explicitly managed PostgreSQL transaction.
-- Application DDL/DML role: direct INSERT privileges on orders should be restricted.
-- Order placement and consumption must go through place_order.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TYPE challenge_diet AS ENUM (
    'veg',
    'jain',
    'eggetarian',
    'nonveg'
);

CREATE TYPE dish_veg_type AS ENUM (
    'veg',
    'egg',
    'nonveg'
);

CREATE TYPE cart_status AS ENUM (
    'active',
    'converted',
    'abandoned'
);

CREATE TYPE order_status AS ENUM (
    'PLACED',
    'ACCEPTED',
    'PREPARING',
    'OUT_FOR_DELIVERY',
    'DELIVERED',
    'CANCELLED'
);

CREATE TABLE users (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    external_subject text,
    email text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT users_external_subject_unique UNIQUE (external_subject),
    CONSTRAINT users_email_unique UNIQUE (email)
);

CREATE TABLE user_profiles (
    user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    diet challenge_diet NOT NULL,
    city text NOT NULL,
    budget_inr numeric(12, 2) NOT NULL DEFAULT 500.00,
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT user_profiles_city_not_blank CHECK (btrim(city) <> ''),
    CONSTRAINT user_profiles_budget_nonnegative CHECK (budget_inr >= 0)
);

CREATE TABLE api_tokens (
    token_hash bytea PRIMARY KEY,
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL,
    revoked_at timestamptz,
    last_used_at timestamptz,
    CONSTRAINT api_tokens_hash_is_sha256 CHECK (octet_length(token_hash) = 32),
    CONSTRAINT api_tokens_expiration_after_creation CHECK (expires_at > created_at),
    CONSTRAINT api_tokens_revocation_after_creation CHECK (revoked_at IS NULL OR revoked_at >= created_at),
    CONSTRAINT api_tokens_last_use_after_creation CHECK (last_used_at IS NULL OR last_used_at >= created_at)
);

CREATE INDEX api_tokens_by_user ON api_tokens(user_id);
CREATE INDEX api_tokens_active ON api_tokens(expires_at) WHERE revoked_at IS NULL;

CREATE TABLE addresses (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    label text,
    line1 text NOT NULL,
    line2 text,
    city text NOT NULL,
    state text,
    postal_code text,
    latitude numeric(9, 6),
    longitude numeric(9, 6),
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT addresses_city_not_blank CHECK (btrim(city) <> ''),
    CONSTRAINT addresses_user_id_id_unique UNIQUE (user_id, id)
);

CREATE INDEX addresses_by_user ON addresses(user_id);

CREATE TABLE restaurants (
    id text PRIMARY KEY,
    name text NOT NULL,
    city text NOT NULL,
    cuisine text NOT NULL,
    description text NOT NULL,
    lat numeric(9, 6) NOT NULL,
    lng numeric(9, 6) NOT NULL,
    rating numeric(3, 1),
    open_hours text NOT NULL,
    is_open boolean NOT NULL,
    price_band integer,
    CONSTRAINT restaurants_price_band_range CHECK (price_band IS NULL OR price_band BETWEEN 1 AND 4)
);

CREATE INDEX restaurants_by_city ON restaurants(city);
CREATE INDEX restaurants_by_cuisine ON restaurants(cuisine);
CREATE INDEX restaurants_open ON restaurants(is_open) WHERE is_open = true;

CREATE TABLE dishes (
    id text PRIMARY KEY,
    restaurant_id text NOT NULL REFERENCES restaurants(id) ON DELETE RESTRICT,
    name text NOT NULL,
    veg_type dish_veg_type NOT NULL,
    jain_friendly boolean NOT NULL,
    spice_level integer NOT NULL,
    price integer NOT NULL,
    prep_minutes integer NOT NULL,
    rating numeric(3, 1),
    CONSTRAINT dishes_restaurant_id_id_unique UNIQUE (restaurant_id, id),
    CONSTRAINT dishes_price_nonnegative CHECK (price >= 0),
    CONSTRAINT dishes_prep_minutes_nonnegative CHECK (prep_minutes >= 0)
);

CREATE INDEX dishes_by_restaurant ON dishes(restaurant_id);
CREATE INDEX dishes_by_veg_type ON dishes(veg_type);
CREATE INDEX dishes_by_jain_friendly ON dishes(jain_friendly);
CREATE INDEX dishes_by_price ON dishes(price);
CREATE INDEX dishes_by_prep_minutes ON dishes(prep_minutes);
CREATE INDEX dishes_by_spice_level ON dishes(spice_level);

CREATE TABLE allergens (
    code text PRIMARY KEY,
    CONSTRAINT allergens_supported_codes CHECK (
        code IN ('dairy', 'gluten', 'soy', 'peanut', 'tree_nut', 'egg', 'shellfish')
    )
);

INSERT INTO allergens (code) VALUES
    ('dairy'),
    ('gluten'),
    ('soy'),
    ('peanut'),
    ('tree_nut'),
    ('egg'),
    ('shellfish')
ON CONFLICT (code) DO NOTHING;

CREATE TABLE user_allergens (
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    allergen_code text NOT NULL REFERENCES allergens(code) ON DELETE RESTRICT,
    PRIMARY KEY (user_id, allergen_code)
);

CREATE INDEX user_allergens_by_allergen ON user_allergens(allergen_code);

CREATE TABLE dish_allergens (
    dish_id text NOT NULL REFERENCES dishes(id) ON DELETE CASCADE,
    allergen_code text NOT NULL REFERENCES allergens(code) ON DELETE RESTRICT,
    PRIMARY KEY (dish_id, allergen_code)
);

CREATE INDEX dish_allergens_by_allergen ON dish_allergens(allergen_code);

CREATE TABLE carts (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    restaurant_id text REFERENCES restaurants(id) ON DELETE RESTRICT,
    version bigint NOT NULL DEFAULT 0,
    content_fingerprint bytea,
    status cart_status NOT NULL DEFAULT 'active',
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT carts_version_nonnegative CHECK (version >= 0),
    CONSTRAINT carts_fingerprint_is_sha256 CHECK (
        content_fingerprint IS NULL OR octet_length(content_fingerprint) = 32
    ),
    CONSTRAINT carts_user_id_id_unique UNIQUE (user_id, id)
);

CREATE UNIQUE INDEX one_active_cart_per_user ON carts(user_id) WHERE status = 'active';
CREATE INDEX carts_by_user ON carts(user_id);
CREATE INDEX carts_by_restaurant ON carts(restaurant_id);

COMMENT ON COLUMN carts.restaurant_id IS
'A populated cart remains bound to this restaurant. Deleting cart items does not reset restaurant_id; only an intentional application-level cart reset may do so.';

CREATE TABLE cart_items (
    cart_id uuid NOT NULL REFERENCES carts(id) ON DELETE CASCADE,
    dish_id text NOT NULL,
    restaurant_id text NOT NULL,
    quantity integer NOT NULL,
    PRIMARY KEY (cart_id, dish_id),
    CONSTRAINT cart_items_quantity_positive CHECK (quantity > 0),
    CONSTRAINT cart_items_dish_belongs_to_restaurant
        FOREIGN KEY (restaurant_id, dish_id)
        REFERENCES dishes(restaurant_id, id)
        ON DELETE RESTRICT
);

CREATE INDEX cart_items_by_dish ON cart_items(dish_id);
CREATE INDEX cart_items_by_restaurant ON cart_items(restaurant_id);

CREATE OR REPLACE FUNCTION protect_cart_restaurant()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    IF NEW.restaurant_id IS DISTINCT FROM OLD.restaurant_id
       AND EXISTS (
           SELECT 1 FROM cart_items WHERE cart_id = OLD.id
       ) THEN
        RAISE EXCEPTION 'A cart with items cannot change restaurants';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER protect_cart_restaurant_trigger
BEFORE UPDATE OF restaurant_id ON carts
FOR EACH ROW
EXECUTE FUNCTION protect_cart_restaurant();

CREATE OR REPLACE FUNCTION validate_cart_item()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
    cart_restaurant text;
    dish_restaurant text;
BEGIN
    SELECT c.restaurant_id
      INTO cart_restaurant
      FROM carts c
     WHERE c.id = NEW.cart_id
     FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Cart % does not exist', NEW.cart_id;
    END IF;

    SELECT d.restaurant_id
      INTO dish_restaurant
      FROM dishes d
     WHERE d.id = NEW.dish_id
     FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Dish % does not exist', NEW.dish_id;
    END IF;

    IF cart_restaurant IS NULL THEN
        UPDATE carts
           SET restaurant_id = dish_restaurant,
               updated_at = now()
         WHERE id = NEW.cart_id;
        NEW.restaurant_id := dish_restaurant;
    ELSE
        IF dish_restaurant IS DISTINCT FROM cart_restaurant THEN
            RAISE EXCEPTION 'Dish restaurant % does not match cart restaurant %',
                dish_restaurant, cart_restaurant;
        END IF;
        NEW.restaurant_id := cart_restaurant;
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER validate_cart_item_trigger
BEFORE INSERT OR UPDATE OF cart_id, dish_id, restaurant_id
ON cart_items
FOR EACH ROW
EXECUTE FUNCTION validate_cart_item();

CREATE OR REPLACE FUNCTION invalidate_cart_fingerprint()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
    target_cart uuid;
BEGIN
    IF TG_OP = 'DELETE' THEN
        target_cart := OLD.cart_id;
    ELSE
        target_cart := NEW.cart_id;
    END IF;

    IF TG_OP = 'UPDATE'
       AND OLD.cart_id IS DISTINCT FROM NEW.cart_id THEN
        UPDATE carts
           SET version = version + 1,
               content_fingerprint = NULL,
               updated_at = now()
         WHERE id = OLD.cart_id;
        IF NOT FOUND THEN
            RAISE EXCEPTION 'Cart % does not exist', OLD.cart_id;
        END IF;
    END IF;

    UPDATE carts
       SET version = version + 1,
           content_fingerprint = NULL,
           updated_at = now()
     WHERE id = target_cart;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Cart % does not exist', target_cart;
    END IF;

    IF TG_OP = 'DELETE' THEN
        RETURN OLD;
    ELSE
        RETURN NEW;
    END IF;
END;
$$;

CREATE TRIGGER invalidate_cart_fingerprint_insert_update
AFTER INSERT OR UPDATE ON cart_items
FOR EACH ROW
EXECUTE FUNCTION invalidate_cart_fingerprint();

CREATE TRIGGER invalidate_cart_fingerprint_delete
AFTER DELETE ON cart_items
FOR EACH ROW
EXECUTE FUNCTION invalidate_cart_fingerprint();

CREATE TABLE orders (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    address_id uuid NOT NULL,
    restaurant_id text NOT NULL REFERENCES restaurants(id) ON DELETE RESTRICT,
    confirmation_id_hash bytea NOT NULL,
    status order_status NOT NULL DEFAULT 'PLACED',
    total_inr numeric(12, 2) NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT orders_address_belongs_to_user
        FOREIGN KEY (user_id, address_id)
        REFERENCES addresses(user_id, id)
        ON DELETE RESTRICT,
    CONSTRAINT orders_confirmation_unique UNIQUE (confirmation_id_hash),
    CONSTRAINT orders_total_nonnegative CHECK (total_inr >= 0)
);

CREATE INDEX orders_by_user ON orders(user_id);
CREATE INDEX orders_by_user_status ON orders(user_id, status);
CREATE INDEX orders_by_address ON orders(address_id);
CREATE INDEX orders_by_restaurant ON orders(restaurant_id);

CREATE TABLE order_items (
    order_id uuid NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
    dish_id text NOT NULL,
    restaurant_id text NOT NULL,
    dish_name_snapshot text NOT NULL,
    restaurant_name_snapshot text NOT NULL,
    quantity integer NOT NULL,
    unit_price_inr numeric(12, 2) NOT NULL,
    PRIMARY KEY (order_id, dish_id),
    CONSTRAINT order_items_dish_belongs_to_restaurant
        FOREIGN KEY (restaurant_id, dish_id)
        REFERENCES dishes(restaurant_id, id)
        ON DELETE RESTRICT,
    CONSTRAINT order_items_quantity_positive CHECK (quantity > 0),
    CONSTRAINT order_items_unit_price_nonnegative CHECK (unit_price_inr >= 0)
);

CREATE INDEX order_items_by_dish ON order_items(dish_id);
CREATE INDEX order_items_by_restaurant ON order_items(restaurant_id);

CREATE TABLE order_confirmations (
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    confirmation_id_hash bytea PRIMARY KEY,
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    address_id uuid NOT NULL,
    cart_id uuid NOT NULL,
    restaurant_id text NOT NULL REFERENCES restaurants(id) ON DELETE RESTRICT,
    cart_version bigint NOT NULL,
    cart_fingerprint bytea NOT NULL,
    cart_snapshot jsonb NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL,
    used_at timestamptz,
    order_id uuid,
    CONSTRAINT order_confirmations_id_unique UNIQUE (id),
    CONSTRAINT order_confirmations_hash_is_sha256
        CHECK (octet_length(confirmation_id_hash) = 32),
    CONSTRAINT order_confirmations_fingerprint_is_sha256
        CHECK (octet_length(cart_fingerprint) = 32),
    CONSTRAINT order_confirmations_cart_version_nonnegative
        CHECK (cart_version >= 0),
    CONSTRAINT order_confirmations_address_belongs_to_user
        FOREIGN KEY (user_id, address_id)
        REFERENCES addresses(user_id, id)
        ON DELETE RESTRICT,
    CONSTRAINT order_confirmations_cart_belongs_to_user
        FOREIGN KEY (user_id, cart_id)
        REFERENCES carts(user_id, id)
        ON DELETE RESTRICT,
    CONSTRAINT order_confirmations_expiration_after_creation
        CHECK (expires_at > created_at),
    CONSTRAINT order_confirmations_used_not_before_creation
        CHECK (used_at IS NULL OR used_at >= created_at),
    CONSTRAINT order_confirmations_cart_snapshot_object
        CHECK (jsonb_typeof(cart_snapshot) = 'object'),
    CONSTRAINT order_confirmations_user_hash_unique
        UNIQUE (user_id, confirmation_id_hash),
    CONSTRAINT order_confirmations_order_unique UNIQUE (order_id),
    CONSTRAINT order_confirmations_order_fk
        FOREIGN KEY (order_id)
        REFERENCES orders(id)
        ON DELETE RESTRICT
        DEFERRABLE INITIALLY DEFERRED,
    CONSTRAINT order_confirmations_consumption_pair
        CHECK (
            (used_at IS NULL AND order_id IS NULL)
            OR
            (used_at IS NOT NULL AND order_id IS NOT NULL)
        )
);

CREATE INDEX confirmations_by_user ON order_confirmations(user_id);
CREATE INDEX confirmations_pending ON order_confirmations(expires_at) WHERE used_at IS NULL;

ALTER TABLE orders
    ADD CONSTRAINT orders_confirmation_belongs_to_user
    FOREIGN KEY (user_id, confirmation_id_hash)
    REFERENCES order_confirmations(user_id, confirmation_id_hash)
    ON DELETE RESTRICT;

CREATE OR REPLACE FUNCTION validate_order_confirmation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
    confirmation record;
    live_cart record;
    restaurant_open boolean;
BEGIN
    SELECT c.*
      INTO confirmation
      FROM order_confirmations c
     WHERE c.confirmation_id_hash = NEW.confirmation_id_hash
       AND c.user_id = NEW.user_id
     FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Confirmation does not exist';
    END IF;

    IF confirmation.address_id IS DISTINCT FROM NEW.address_id THEN
        RAISE EXCEPTION 'Confirmation address mismatch';
    END IF;

    IF confirmation.restaurant_id IS DISTINCT FROM NEW.restaurant_id THEN
        RAISE EXCEPTION 'Confirmation restaurant mismatch';
    END IF;

    IF confirmation.used_at IS NULL
       OR confirmation.order_id IS DISTINCT FROM NEW.id THEN
        RAISE EXCEPTION 'Confirmation is not consumed for this order';
    END IF;

    IF confirmation.expires_at <= now() THEN
        RAISE EXCEPTION 'Confirmation has expired';
    END IF;

    SELECT ca.*
      INTO live_cart
      FROM carts ca
     WHERE ca.id = confirmation.cart_id
       AND ca.user_id = confirmation.user_id
     FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Confirmation cart does not exist';
    END IF;

    IF live_cart.status IS DISTINCT FROM 'active'::cart_status THEN
        RAISE EXCEPTION 'Confirmation cart is not active';
    END IF;

    IF live_cart.restaurant_id IS DISTINCT FROM confirmation.restaurant_id THEN
        RAISE EXCEPTION 'Confirmation cart restaurant mismatch';
    END IF;

    IF live_cart.version IS DISTINCT FROM confirmation.cart_version
       OR live_cart.content_fingerprint IS DISTINCT FROM confirmation.cart_fingerprint THEN
        RAISE EXCEPTION 'Cart changed after preview';
    END IF;

    SELECT r.is_open
      INTO restaurant_open
      FROM restaurants r
     WHERE r.id = confirmation.restaurant_id
     FOR UPDATE;

    IF restaurant_open IS NOT TRUE THEN
        RAISE EXCEPTION 'Restaurant % is closed', confirmation.restaurant_id;
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER validate_order_confirmation_trigger
BEFORE INSERT ON orders
FOR EACH ROW
EXECUTE FUNCTION validate_order_confirmation();

CREATE OR REPLACE FUNCTION validate_order_item()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
    order_restaurant text;
    dish_restaurant text;
    restaurant_open boolean;
BEGIN
    SELECT o.restaurant_id
      INTO order_restaurant
      FROM orders o
     WHERE o.id = NEW.order_id
     FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Order % does not exist', NEW.order_id;
    END IF;

    SELECT d.restaurant_id
      INTO dish_restaurant
      FROM dishes d
     WHERE d.id = NEW.dish_id
     FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Dish % does not exist', NEW.dish_id;
    END IF;

    IF dish_restaurant IS DISTINCT FROM NEW.restaurant_id
       OR NEW.restaurant_id IS DISTINCT FROM order_restaurant THEN
        RAISE EXCEPTION 'Dish/restaurant/order mismatch';
    END IF;

    SELECT r.is_open
      INTO restaurant_open
      FROM restaurants r
     WHERE r.id = NEW.restaurant_id
     FOR UPDATE;

    IF restaurant_open IS NOT TRUE THEN
        RAISE EXCEPTION 'Restaurant % is closed', NEW.restaurant_id;
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER validate_order_item_trigger
BEFORE INSERT OR UPDATE OF order_id, dish_id, restaurant_id
ON order_items
FOR EACH ROW
EXECUTE FUNCTION validate_order_item();

CREATE OR REPLACE FUNCTION enforce_order_status_transition()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    IF NEW.status IS NOT DISTINCT FROM OLD.status THEN
        RETURN NEW;
    END IF;

    IF OLD.status IN ('DELIVERED', 'CANCELLED') THEN
        RAISE EXCEPTION 'Order % is terminal', OLD.id;
    END IF;

    IF NEW.status = 'CANCELLED' THEN
        RETURN NEW;
    END IF;

    IF OLD.status = 'PLACED' AND NEW.status = 'ACCEPTED' THEN
        RETURN NEW;
    END IF;

    IF OLD.status = 'ACCEPTED' AND NEW.status = 'PREPARING' THEN
        RETURN NEW;
    END IF;

    IF OLD.status = 'PREPARING' AND NEW.status = 'OUT_FOR_DELIVERY' THEN
        RETURN NEW;
    END IF;

    IF OLD.status = 'OUT_FOR_DELIVERY' AND NEW.status = 'DELIVERED' THEN
        RETURN NEW;
    END IF;

    RAISE EXCEPTION 'Invalid order status transition from % to %',
        OLD.status, NEW.status;
END;
$$;

CREATE TRIGGER enforce_order_status_transition_trigger
BEFORE UPDATE OF status ON orders
FOR EACH ROW
EXECUTE FUNCTION enforce_order_status_transition();

CREATE OR REPLACE PROCEDURE place_order(
    p_user_id uuid,
    p_confirmation_id_hash bytea
)
LANGUAGE plpgsql
AS $$
DECLARE
    v_confirmation order_confirmations%ROWTYPE;
    v_cart carts%ROWTYPE;
    v_order_id uuid;
    v_total numeric(12, 2);
    v_item_count bigint;
    v_mismatched_item_count bigint;
    v_restaurant_open boolean;
BEGIN
    SELECT c.*
      INTO v_confirmation
      FROM order_confirmations c
     WHERE c.confirmation_id_hash = p_confirmation_id_hash
       AND c.user_id = p_user_id
     FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Confirmation not found';
    END IF;

    IF v_confirmation.used_at IS NOT NULL
       OR v_confirmation.order_id IS NOT NULL THEN
        RAISE EXCEPTION 'Confirmation has already been used';
    END IF;

    IF v_confirmation.expires_at <= now() THEN
        RAISE EXCEPTION 'Confirmation has expired';
    END IF;

    SELECT ca.*
      INTO v_cart
      FROM carts ca
     WHERE ca.id = v_confirmation.cart_id
       AND ca.user_id = p_user_id
     FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Confirmation cart not found';
    END IF;

    IF v_cart.status IS DISTINCT FROM 'active'::cart_status THEN
        RAISE EXCEPTION 'Cart is not active';
    END IF;

    IF v_cart.restaurant_id IS DISTINCT FROM v_confirmation.restaurant_id THEN
        RAISE EXCEPTION 'Confirmation cart restaurant mismatch';
    END IF;

    IF v_cart.version IS DISTINCT FROM v_confirmation.cart_version
       OR v_cart.content_fingerprint IS DISTINCT FROM v_confirmation.cart_fingerprint THEN
        RAISE EXCEPTION 'Cart changed after preview';
    END IF;

    SELECT r.is_open
      INTO v_restaurant_open
      FROM restaurants r
     WHERE r.id = v_confirmation.restaurant_id
     FOR UPDATE;

    IF v_restaurant_open IS NOT TRUE THEN
        RAISE EXCEPTION 'Restaurant % is closed', v_confirmation.restaurant_id;
    END IF;

    SELECT COUNT(*)
      INTO v_item_count
      FROM cart_items ci
     WHERE ci.cart_id = v_cart.id;

    IF v_item_count = 0 THEN
        RAISE EXCEPTION 'Cannot place an empty cart';
    END IF;

    SELECT COUNT(*)
      INTO v_mismatched_item_count
      FROM cart_items ci
      JOIN dishes d ON d.id = ci.dish_id
     WHERE ci.cart_id = v_cart.id
       AND (
           ci.restaurant_id IS DISTINCT FROM v_confirmation.restaurant_id
           OR d.restaurant_id IS DISTINCT FROM v_confirmation.restaurant_id
       );

    IF v_mismatched_item_count <> 0 THEN
        RAISE EXCEPTION 'Cart contains restaurant mismatches';
    END IF;

    SELECT COALESCE(SUM(ci.quantity * d.price), 0)
      INTO v_total
      FROM cart_items ci
      JOIN dishes d
        ON d.id = ci.dish_id
       AND d.restaurant_id = ci.restaurant_id
     WHERE ci.cart_id = v_cart.id;

    v_order_id := gen_random_uuid();

    UPDATE order_confirmations
       SET used_at = now(),
           order_id = v_order_id
     WHERE confirmation_id_hash = v_confirmation.confirmation_id_hash
       AND user_id = p_user_id
       AND used_at IS NULL
       AND order_id IS NULL;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Confirmation could not be consumed';
    END IF;

    INSERT INTO orders (
        id,
        user_id,
        address_id,
        restaurant_id,
        confirmation_id_hash,
        status,
        total_inr
    )
    VALUES (
        v_order_id,
        p_user_id,
        v_confirmation.address_id,
        v_confirmation.restaurant_id,
        v_confirmation.confirmation_id_hash,
        'PLACED',
        v_total
    );

    INSERT INTO order_items (
        order_id,
        dish_id,
        restaurant_id,
        dish_name_snapshot,
        restaurant_name_snapshot,
        quantity,
        unit_price_inr
    )
    SELECT
        v_order_id,
        ci.dish_id,
        ci.restaurant_id,
        d.name,
        r.name,
        ci.quantity,
        d.price
    FROM cart_items ci
    JOIN dishes d
      ON d.id = ci.dish_id
     AND d.restaurant_id = ci.restaurant_id
    JOIN restaurants r
      ON r.id = ci.restaurant_id
    WHERE ci.cart_id = v_cart.id;

    UPDATE carts
       SET status = 'converted',
           updated_at = now()
     WHERE id = v_cart.id
       AND user_id = p_user_id
       AND status = 'active';

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Cart could not be converted';
    END IF;
END;
$$;
