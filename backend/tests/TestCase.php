<?php

namespace Tests;

use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Foundation\Testing\TestCase as BaseTestCase;

abstract class TestCase extends BaseTestCase
{
    use RefreshDatabase;

    protected bool $seed = true;

    protected function beforeRefreshingDatabase(): void
    {
        foreach ($this->connectionsToTransact() as $name) {
            $connection = $this->app->make('db')->connection($name);
            if ($connection->getDatabaseName() !== 'ceh_test'
                || $connection->selectOne('SELECT DATABASE() AS name')->name !== 'ceh_test') {
                throw new \RuntimeException('TEST BI CHAN: Actual connection must be ceh_test before refresh.');
            }
        }
    }

    protected function setUp(): void
    {
        $database = $_SERVER['DB_DATABASE'] ?? $_ENV['DB_DATABASE'] ?? getenv('DB_DATABASE');

        if ($database !== 'ceh_test') {
            throw new \RuntimeException('TEST BI CHAN: Chi duoc chay test tren database ceh_test!');
        }

        parent::setUp();
    }
}
