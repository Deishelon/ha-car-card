# HA Car Card

A small Lovelace card for a car. The name and status sit on the top line. The battery is the large number, with extra
facts beside it. Everything else is a two-column grid.

Each block can read an entity, or you can set the words yourself. `text`, `subtext`, `color`, and `visibility` accept
either a plain string or a Home Assistant template.

|                            |                            |
|----------------------------|----------------------------|
| ![Model 3](assets/m3p.png) | ![Model YL](assets/yl.png) |

## Install

Copy `car-card.js` to `config/www/car-ha-card/car-card.js`.

Settings → Dashboards → Resources → Add:

- URL: `/local/car-ha-card/car-card.js`
- Type: JavaScript module

```yaml
type: custom:car-card
name: Car
hero:
  main: sensor.car_soc
  extra:
    - item: sensor.car_charge_time
      label: Time left
    - item: sensor.car_current
      label: Current
      color: var(--primary-color)
      is_visible: "{{ is_state('sensor.car_charging_status', 'charging') }}"
pill:
  items:
    - entity: sensor.car_charging_status
      color: >
        {{ 'var(--success-color)' if is_state('sensor.car_charging_status', 'charging') else 'var(--secondary-text-color)' }}
    - entity: sensor.car_plugged
      color: var(--primary-color)
cells:
  - entity: sensor.car_current
    label: Current
  - entity: number.car_charge_limit
    label: Limit
  - entity: sensor.car_licence
    label: Licence left
```

A block with an `entity` opens that entity's more-info dialog when tapped. Set `tap_action: none` to keep the text and
skip the dialog.

## Card options

| Option    | Meaning                                                                                                                                  |
|-----------|------------------------------------------------------------------------------------------------------------------------------------------|
| `name`    | Title on the left of the header. Leave it out to hide the title.                                                                         |
| `hero`    | Large battery block, with a bar when the value is a number. `main` is the battery entity. `extra` is a list of facts drawn to its right. |
| `pill`    | Status row on the right of the header. `items` is a list, and each item is drawn in order.                                               |
| `cells`   | Grid under the battery. Order is the order in the list.                                                                                  |
| `columns` | Grid columns. Default `2`. From 1 to 4. With 2 columns, a leftover cell spans the row.                                                   |

`hero` and `pill` can be left out. An empty `cells` list leaves out the grid.

`main` may be the entity id, or an object with the block keys below. `label` on `main`, or on `hero` when `main` is an
entity id, is a small line above the battery number. `bar`, `bar_height`, and `max` may sit on `hero` or on that object.
`false` hides the bar. The bar is hidden on its own when the value is not a number. `bar_height` is the bar thickness in
pixels, from 1 to 24. Default `6`. `max` is the value that fills the bar. Default `100`.

Each entry in `extra` has:

| Option       | Meaning                                                                                                                                    |
|--------------|--------------------------------------------------------------------------------------------------------------------------------------------|
| `item`       | Entity id. The value is the formatted state. Tapping opens more-info.                                                                      |
| `label`      | Small line above the value. Without it, the friendly name is used.                                                                         |
| `color`      | Colour of the value. A CSS colour, or a template.                                                                                          |
| `is_visible` | `false` hides the fact. A template that renders `false`, `no`, `off`, `0`, `none`, or `hidden` also hides it. Left out, the fact is shown. |

## Block options

These keys work on `hero.main` when it is an object, every pill item, and every item in `cells`.

| Option       | Meaning                                                                                                                                              |
|--------------|------------------------------------------------------------------------------------------------------------------------------------------------------|
| `entity`     | Value comes from this entity when `text` is not set, using Home Assistant's formatted state (the same text as more-info). Also the more-info target. |
| `label`      | Small line. Used when `subtext` is not set. Otherwise the entity friendly name.                                                                      |
| `text`       | The value. A plain string, or a template. Replaces the entity state.                                                                                 |
| `subtext`    | The small line. A plain string, or a template. Replaces `label`.                                                                                     |
| `unit`       | Drawn after the value. Without it, the entity unit is used, and only when `text` is not set.                                                         |
| `color`      | Colour of the value. A CSS colour, or a template that renders one. On the battery it also colours the bar.                                           |
| `visibility` | `false` hides the block. A template that renders `false`, `no`, `off`, `0`, `none`, or `hidden` also hides it.                                       |
| `tap_action` | `none` disables more-info. Any other value, or leaving it out, opens more-info when `entity` is set.                                                 |

Each pill item uses those same keys. The label is the entity state, plus the unit when the entity has one. `color` is a
CSS colour or a template, and the dot uses it. With no colour, the item uses the secondary text colour. A `pill` with
`entity` or `text` and no `items` list is drawn as one item.

## Templates

A value is a template when it contains `{{`. The card subscribes to Home Assistant's template renderer, so the block
updates when the template's entities change.

```yaml
type: custom:car-card
name: Car
hero:
  main: sensor.car_soc
  color: >
    {% set soc = states('sensor.car_soc') | float(0) %}
    {{ '#a15c00' if soc < 20 else 'var(--primary-color)' }}
  extra:
    - item: sensor.car_charge_time
      label: Time left
      is_visible: "{{ is_state('sensor.car_charging_status', 'charging') }}"
pill:
  items:
    - entity: sensor.car_charging_status
      color: >
        {{ 'var(--success-color)' if is_state('sensor.car_charging_status', 'charging') else 'var(--secondary-text-color)' }}
cells:
  - entity: sensor.car_current
    label: Current
    visibility: "{{ is_state('binary_sensor.car_charging', 'on') }}"
  - text: "{{ states('sensor.car_licence') }}"
    unit: days
    subtext: Licence left
    entity: sensor.car_licence
```

`entity` is optional on a template block. Without it, the block is text only and does not open more-info.

## Preview

`preview.html` loads the card with dummy entities in the browser, outside Home Assistant. Templates are not rendered
there.
