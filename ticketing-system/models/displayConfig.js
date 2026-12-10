module.exports = (sequelize, DataTypes) => {
  const DisplayConfig = sequelize.define('DisplayConfig', {
    id: {
      type: DataTypes.INTEGER,
      primaryKey: true,
      autoIncrement: true
    },
    name: {
      type: DataTypes.STRING,
      allowNull: false
    },
    description: {
      type: DataTypes.TEXT,
      allowNull: true
    },
    config: {
      type: DataTypes.TEXT('long'),
      allowNull: false,
      get() {
        const rawValue = this.getDataValue('config');
        return rawValue ? JSON.parse(rawValue) : null;
      },
      set(value) {
        this.setDataValue('config', JSON.stringify(value));
      }
    },
    isActive: {
      type: DataTypes.BOOLEAN,
      defaultValue: false
    },
    screenId: {
      type: DataTypes.STRING,
      allowNull: true
    }
  }, {
    tableName: 'display_configs',
    timestamps: true
  });

  return DisplayConfig;
};
