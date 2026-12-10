module.exports = (sequelize, DataTypes) => {
  const BreakingNews = sequelize.define('BreakingNews', {
    id: {
      type: DataTypes.INTEGER,
      autoIncrement: true,
      primaryKey: true,
    },
    title: {
      type: DataTypes.STRING(255),
      allowNull: false,
    },
    content: {
      type: DataTypes.TEXT,
      allowNull: false,
    },
    language: {
      type: DataTypes.STRING(5),
      allowNull: false,
      defaultValue: 'en',
    },
    displayDurationSec: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 8,
    },
    enabled: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: true,
    },
    startAt: {
      type: DataTypes.DATE,
      allowNull: true,
    },
    endAt: {
      type: DataTypes.DATE,
      allowNull: true,
    },
    order: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 0,
    },
  }, {
    tableName: 'breaking_news',
    timestamps: true,
    indexes: [
      { fields: ['enabled'] },
      { fields: ['startAt'] },
      { fields: ['endAt'] },
      { fields: ['order'] },
    ],
  });

  return BreakingNews;
};
